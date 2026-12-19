"""
Realistic, Reproducible Synthetic Evaluation Dataset & 7-Point Validator for LocalCraft.

Design Principles:
- NEVER modifies production MySQL tables (100% in-memory synthetic supplement).
- Reuses authentic real CraftVillages, Products, and Workshops from MySQL (read-only),
  filtering out obvious test placeholder villages (e.g., 'ggg', 'vbbbbbbbbbbbbbb').
- Explicitly marks every generated record with `is_synthetic=True` and provenance metadata.
- Uses verified Vietnamese craft villages, realistic VND pricing, skewed popularity
  distributions, and diverse tourist profiles (default 24 profiles, fixed random seed).
- Runs a 7-point Data Validation & Quality Control check before evaluation.
"""

from __future__ import annotations

import logging
import random
import statistics
from collections import Counter, defaultdict
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta
from typing import Any, Optional

from django.db.models import F
from django.utils import timezone

from apps.products.models import Product
from apps.villages.models import CraftVillage
from apps.workshops.models import Workshop, WorkshopSession

logger = logging.getLogger(__name__)

SYNTHETIC_DATA_SOURCE = 'synthetic_localcraft_eval_v1'

# Verified Vietnamese craft village geographical references (province -> valid craft domains)
VERIFIED_VN_PROVINCES: set[str] = {
    'Hà Nội',
    'Thừa Thiên Huế',
    'Đà Nẵng',
    'Đồng Tháp',
    'Bình Dương',
    'Hải Dương',
    'Bắc Ninh',
    'Quảng Nam',
    'An Giang',
    'TP. Hồ Chí Minh',
    'Ninh Bình',
    'Nam Định',
}

# Realistic supplemental Vietnamese craft products (used only in-memory for synthetic evaluation)
# Each entry maps to an authentic existing Vietnamese craft village by normalized keyword.
SUPPLEMENTAL_PRODUCTS_CATALOG: list[dict[str, Any]] = [
    {
        'village_keyword': 'Bát Tràng',
        'name': 'Bộ Ấm Chén Men Lam Bát Tràng Vẽ Hoa Sen Thủ Công',
        'category': 'Gốm sứ',
        'description': 'Bộ ấm trà 6 chén gốm Bát Tràng vẽ tay họa tiết hoa sen cổ điển, nung khử 1280°C.',
        'price': 520000.0,
        'stock': 18,
    },
    {
        'village_keyword': 'Bát Tràng',
        'name': 'Bình Hút Lộc Men Rạn Cổ Bát Tràng Đắp Nổi',
        'category': 'Gốm sứ',
        'description': 'Bình gốm phong thủy men rạn cổ truyền Bát Tràng, chế tác thủ công bởi nghệ nhân địa phương.',
        'price': 980000.0,
        'stock': 9,
    },
    {
        'village_keyword': 'Thủy Xuân',
        'name': 'Hộp Hương Trầm Tự Nhiên Thủy Xuân Huế (100 Nén)',
        'category': 'Hương trầm',
        'description': 'Hương trầm sạch làm từ bột trầm hương tự nhiên và tăm tre nhuộm màu truyền thống làng Thủy Xuân.',
        'price': 185000.0,
        'stock': 45,
    },
    {
        'village_keyword': 'Thủy Xuân',
        'name': 'Nụ Trầm Hương Nguyên Chất Kèm Thác Khói Gốm Huế',
        'category': 'Hương trầm',
        'description': 'Bộ nụ trầm hương Thủy Xuân thơm dịu nhẹ, phù hợp thiền định và không gian trà đạo.',
        'price': 360000.0,
        'stock': 22,
    },
    {
        'village_keyword': 'Vạn Phúc',
        'name': 'Khăn Choàng Lụa Tơ Tằm Vạn Phúc Dệt Vân Hoa Chìm',
        'category': 'Lụa dệt',
        'description': 'Khăn lụa 100% tơ tằm tự nhiên dệt trên khung cửi cổ truyền làng Vạn Phúc, mềm nhẹ thoáng mát.',
        'price': 490000.0,
        'stock': 20,
    },
    {
        'village_keyword': 'Non Nước',
        'name': 'Tượng Tỳ Hưu Đá Cẩm Thạch Non Nước Chạm Tay',
        'category': 'Đá mỹ nghệ',
        'description': 'Tượng điêu khắc thủ công từ đá cẩm thạch tự nhiên Ngũ Hành Sơn, đánh bóng mịn.',
        'price': 850000.0,
        'stock': 10,
    },
    {
        'village_keyword': 'Định Yên',
        'name': 'Chiếu Lác Hoa Văn Cổ Truyền Làng Định Yên (1m6x2m)',
        'category': 'Mây tre',
        'description': 'Chiếu cói dệt tay từ sợi lác tự nhiên phơi nắng Đồng Tháp, bền đẹp và thoáng khí.',
        'price': 340000.0,
        'stock': 25,
    },
    {
        'village_keyword': 'Tương Bình Hiệp',
        'name': 'Khay Trà Sơn Mài Khảm Trai Tương Bình Hiệp',
        'category': 'Sơn mài',
        'description': 'Khay trà gỗ phủ nhiều lớp sơn ta truyền thống và khảm vỏ trai tự nhiên thủ công.',
        'price': 720000.0,
        'stock': 14,
    },
    {
        'village_keyword': 'Chu Đậu',
        'name': 'Đĩa Trang Trí Gốm Hoa Lam Chu Đậu Họa Tiết Cúc Đại Đóa',
        'category': 'Gốm sứ',
        'description': 'Đĩa gốm men tro trấu vẽ lam cổ phục dựng dòng gốm Chu Đậu thế kỷ XV tại Hải Dương.',
        'price': 640000.0,
        'stock': 12,
    },
    {
        'village_keyword': 'Đông Hồ',
        'name': 'Tranh Dân Gian Đông Hồ Đám Cưới Chuột Giấy Điệp Khung Gỗ',
        'category': 'Tranh dân gian',
        'description': 'Tranh in ván khắc gỗ thủ công trên giấy dó quét điệp tự nhiên, màu khoáng dân gian Bắc Ninh.',
        'price': 290000.0,
        'stock': 30,
    },
    {
        'village_keyword': 'Thanh Hà',
        'name': 'Đèn Ngủ Gốm Đất Nung Thanh Hà Hội An Chạm Thủng',
        'category': 'Gốm sứ',
        'description': 'Đèn bàn đất nung không men mộc mạc đặc trưng làng gốm Thanh Hà ven sông Thu Bồn.',
        'price': 310000.0,
        'stock': 19,
    },
    {
        'village_keyword': 'Kim Bồng',
        'name': 'Hộp Đựng Trà Gỗ Mít Chạm Hoa Văn Kim Bồng Hội An',
        'category': 'Điêu khắc gỗ',
        'description': 'Hộp trà chạm khắc tinh xảo từ gỗ mít tự nhiên bởi nghệ nhân làng mộc Kim Bồng.',
        'price': 560000.0,
        'stock': 15,
    },
    {
        'village_keyword': 'Phường Đúc',
        'name': 'Lư Xông Trầm Đồng Đúc Thủ Công Phường Đúc Huế',
        'category': 'Đúc đồng',
        'description': 'Lư đồng mini đúc khuôn đất truyền thống Phường Đúc, họa tiết cung đình Huế.',
        'price': 780000.0,
        'stock': 11,
    },
    {
        'village_keyword': 'Tân Châu',
        'name': 'Khăn Lụa Lãnh Mỹ A Tân Châu Nhuộm Trái Mặc Nưa',
        'category': 'Lụa dệt',
        'description': 'Tuyệt phẩm lụa đen huyền thoại Tân Châu nhuộm thủ công nhiều lần từ nhựa trái mặc nưa.',
        'price': 1150000.0,
        'stock': 8,
    },
]

SUPPLEMENTAL_WORKSHOPS_CATALOG: list[dict[str, Any]] = [
    {
        'village_keyword': 'Bát Tràng',
        'name': 'Workshop Vuốt Bàn Xoay & Vẽ Men Lam Bát Tràng (2.5 Giờ)',
        'category': 'Gốm sứ',
        'description': 'Trải nghiệm tự tay tạo hình cốc/bát trên bàn xoay và vẽ họa tiết men lam cùng nghệ nhân Bát Tràng.',
        'price': 320000.0,
        'duration_minutes': 150,
        'capacity': 16,
    },
    {
        'village_keyword': 'Thủy Xuân',
        'name': 'Trải Nghiệm Se Hương Trầm & Nhuộm Tăm Hoa Thủy Xuân Huế',
        'category': 'Hương trầm',
        'description': 'Học cách trộn bột trầm tự nhiên, se chân hương và xếp bó hoa hương rực rỡ tại làng Thủy Xuân.',
        'price': 220000.0,
        'duration_minutes': 90,
        'capacity': 20,
    },
    {
        'village_keyword': 'Vạn Phúc',
        'name': 'Workshop Dệt Lụa Khung Cửi Cổ & Nhuộm Màu Tự Nhiên Vạn Phúc',
        'category': 'Lụa dệt',
        'description': 'Tìm hiểu quy trình ươm tơ, thử vận hành khung cửi dệt lụa và nhuộm khăn tay tại Hà Đông.',
        'price': 380000.0,
        'duration_minutes': 120,
        'capacity': 12,
    },
    {
        'village_keyword': 'Non Nước',
        'name': 'Trải Nghiệm Chạm Khắc Đá Mini Lưu Niệm Non Nước Đà Nẵng',
        'category': 'Đá mỹ nghệ',
        'description': 'Tự tay mài giũa và khắc họa tiết lên mặt dây chuyền đá tự nhiên dưới sự hướng dẫn của nghệ nhân.',
        'price': 350000.0,
        'duration_minutes': 120,
        'capacity': 10,
    },
    {
        'village_keyword': 'Định Yên',
        'name': 'Workshop Dệt Chiếu Lác & Đan Túi Cói Làng Định Yên Đồng Tháp',
        'category': 'Mây tre',
        'description': 'Khám phá không gian chợ chiếu ma Định Yên và tự tay dệt tấm lót bàn từ sợi lác tự nhiên.',
        'price': 250000.0,
        'duration_minutes': 120,
        'capacity': 15,
    },
    {
        'village_keyword': 'Tương Bình Hiệp',
        'name': 'Workshop Vẽ Sơn Mài & Cẩn Vỏ Trứng Tương Bình Hiệp',
        'category': 'Sơn mài',
        'description': 'Tự tay trang trí tranh sơn mài mini với kỹ thuật cẩn vỏ trứng và mài nước truyền thống Bình Dương.',
        'price': 480000.0,
        'duration_minutes': 180,
        'capacity': 12,
    },
    {
        'village_keyword': 'Chu Đậu',
        'name': 'Workshop Vẽ Gốm Hoa Lam Cổ Chu Đậu Hải Dương',
        'category': 'Gốm sứ',
        'description': 'Tìm hiểu lịch sử gốm Chu Đậu thế kỷ XV và tự tay vẽ họa tiết hoa cúc lên đĩa gốm mộc.',
        'price': 290000.0,
        'duration_minutes': 120,
        'capacity': 15,
    },
    {
        'village_keyword': 'Đông Hồ',
        'name': 'Trải Nghiệm In Tranh Ván Khắc Gỗ Đông Hồ Trên Giấy Điệp',
        'category': 'Tranh dân gian',
        'description': 'Tự tay quét màu tự nhiên lên ván khắc gỗ và in 2 bức tranh dân gian Đông Hồ mang về làm kỷ niệm.',
        'price': 240000.0,
        'duration_minutes': 90,
        'capacity': 18,
    },
    {
        'village_keyword': 'Thanh Hà',
        'name': 'Workshop Nặn Tò He & Gốm Đất Nung Thanh Hà Hội An',
        'category': 'Gốm sứ',
        'description': 'Tự tay chuốt gốm bàn xoay đạp chân và nặn con giống đất nung tại làng gốm 500 năm tuổi Thanh Hà.',
        'price': 260000.0,
        'duration_minutes': 120,
        'capacity': 16,
    },
    {
        'village_keyword': 'Kim Bồng',
        'name': 'Workshop Chạm Khắc Gỗ Thủ Công Cơ Bản Làng Mộc Kim Bồng',
        'category': 'Điêu khắc gỗ',
        'description': 'Làm quen bộ đục truyền thống và tự khắc móc khóa/bảng tên gỗ tại làng mộc Kim Bồng Hội An.',
        'price': 420000.0,
        'duration_minutes': 150,
        'capacity': 10,
    },
    {
        'village_keyword': 'Phường Đúc',
        'name': 'Trải Nghiệm Làm Khuôn Đất & Tìm Hiểu Đúc Đồng Phường Đúc Huế',
        'category': 'Đúc đồng',
        'description': 'Tham quan lò đúc đồng truyền thống Huế và tự tay tạo khuôn họa tiết cung đình trên đất sét.',
        'price': 390000.0,
        'duration_minutes': 150,
        'capacity': 12,
    },
    {
        'village_keyword': 'Tân Châu',
        'name': 'Workshop Nhuộm Lụa Mặc Nưa Truyền Thống Tân Châu An Giang',
        'category': 'Lụa dệt',
        'description': 'Trải nghiệm quy trình nhuộm lụa tự nhiên bằng trái mặc nưa đặc sản vùng biên giới Tân Châu.',
        'price': 450000.0,
        'duration_minutes': 150,
        'capacity': 10,
    },
]

# 24 Diverse Realistic Vietnamese Tourist Archetypes
SYNTHETIC_TOURIST_ARCHETYPES: list[dict[str, Any]] = [
    {'label': 'SYN-U01 (Gốm Hà Nội - Tiết kiệm)', 'categories': ['Gốm sứ'], 'provinces': ['Hà Nội', 'Hải Dương'], 'activities': ['Workshop', 'Mua sắm thủ công'], 'min_budget': 150000, 'max_budget': 600000, 'activity_tier': 'high'},
    {'label': 'SYN-U02 (Gốm sưu tầm - Cao cấp)', 'categories': ['Gốm sứ'], 'provinces': ['Hà Nội', 'Hải Dương', 'Quảng Nam'], 'activities': ['Sản phẩm thủ công', 'Tham quan làng nghề'], 'min_budget': 400000, 'max_budget': 2000000, 'activity_tier': 'high'},
    {'label': 'SYN-U03 (Hương trầm & Đúc đồng Huế)', 'categories': ['Hương trầm', 'Đúc đồng'], 'provinces': ['Thừa Thiên Huế'], 'activities': ['Workshop', 'Trải nghiệm văn hóa'], 'min_budget': 150000, 'max_budget': 850000, 'activity_tier': 'high'},
    {'label': 'SYN-U04 (Lụa tơ tằm Bắc-Nam)', 'categories': ['Lụa dệt'], 'provinces': ['Hà Nội', 'An Giang'], 'activities': ['Mua sắm quà tặng', 'Workshop'], 'min_budget': 300000, 'max_budget': 1500000, 'activity_tier': 'high'},
    {'label': 'SYN-U05 (Hội An Gốm & Mộc)', 'categories': ['Gốm sứ', 'Điêu khắc gỗ'], 'provinces': ['Quảng Nam', 'Đà Nẵng'], 'activities': ['Workshop', 'Trải nghiệm'], 'min_budget': 200000, 'max_budget': 750000, 'activity_tier': 'high'},
    {'label': 'SYN-U06 (Đá mỹ nghệ Miền Trung)', 'categories': ['Đá mỹ nghệ', 'Điêu khắc gỗ'], 'provinces': ['Đà Nẵng', 'Quảng Nam'], 'activities': ['Sản phẩm thủ công', 'Workshop'], 'min_budget': 300000, 'max_budget': 1200000, 'activity_tier': 'medium'},
    {'label': 'SYN-U07 (Tranh Đông Hồ & Văn hóa Bắc Bộ)', 'categories': ['Tranh dân gian', 'Gốm sứ'], 'provinces': ['Bắc Ninh', 'Hà Nội'], 'activities': ['Workshop', 'Văn hóa'], 'min_budget': 150000, 'max_budget': 650000, 'activity_tier': 'high'},
    {'label': 'SYN-U08 (Sơn mài Bình Dương)', 'categories': ['Sơn mài'], 'provinces': ['Bình Dương', 'Miền Nam'], 'activities': ['Mua sắm quà tặng', 'Workshop'], 'min_budget': 350000, 'max_budget': 1400000, 'activity_tier': 'medium'},
    {'label': 'SYN-U09 (Mây tre & Chiếu cói Miền Tây)', 'categories': ['Mây tre', 'Lụa dệt'], 'provinces': ['Đồng Tháp', 'An Giang'], 'activities': ['Workshop', 'Tham quan'], 'min_budget': 150000, 'max_budget': 650000, 'activity_tier': 'medium'},
    {'label': 'SYN-U10 (Du khách Huế ngân sách 200k-500k)', 'categories': ['Hương trầm', 'Gốm sứ'], 'provinces': ['Thừa Thiên Huế', 'Quảng Nam'], 'activities': ['Workshop', 'Trải nghiệm'], 'min_budget': 150000, 'max_budget': 500000, 'activity_tier': 'medium'},
    {'label': 'SYN-U11 (Người yêu mộc & sơn mài)', 'categories': ['Điêu khắc gỗ', 'Sơn mài'], 'provinces': ['Quảng Nam', 'Bình Dương'], 'activities': ['Sản phẩm thủ công', 'Workshop'], 'min_budget': 350000, 'max_budget': 1200000, 'activity_tier': 'medium'},
    {'label': 'SYN-U12 (Sinh viên du lịch Bắc Bộ - Giá rẻ)', 'categories': ['Tranh dân gian', 'Lụa dệt'], 'provinces': ['Hà Nội', 'Bắc Ninh'], 'activities': ['Workshop', 'Trải nghiệm'], 'min_budget': 100000, 'max_budget': 450000, 'activity_tier': 'low'},
    {'label': 'SYN-U13 (Khách tìm quà tặng cao cấp)', 'categories': ['Đúc đồng', 'Sơn mài', 'Lụa dệt'], 'provinces': ['Thừa Thiên Huế', 'Bình Dương', 'An Giang'], 'activities': ['Quà tặng', 'Mua sắm'], 'min_budget': 500000, 'max_budget': 2500000, 'activity_tier': 'high'},
    {'label': 'SYN-U14 (Gia đình trải nghiệm cuối tuần Hà Nội)', 'categories': ['Gốm sứ', 'Lụa dệt', 'Tranh dân gian'], 'provinces': ['Hà Nội', 'Bắc Ninh'], 'activities': ['Workshop', 'Thực hành'], 'min_budget': 200000, 'max_budget': 650000, 'activity_tier': 'high'},
    {'label': 'SYN-U15 (Khám phá Di sản Miền Trung)', 'categories': ['Hương trầm', 'Đúc đồng', 'Đá mỹ nghệ'], 'provinces': ['Miền Trung'], 'activities': ['Tham quan', 'Workshop'], 'min_budget': 200000, 'max_budget': 950000, 'activity_tier': 'medium'},
    {'label': 'SYN-U16 (Khám phá Miền Nam & Tây Nam Bộ)', 'categories': ['Mây tre', 'Sơn mài', 'Lụa dệt'], 'provinces': ['Miền Nam'], 'activities': ['Workshop', 'Sản phẩm thủ công'], 'min_budget': 200000, 'max_budget': 1200000, 'activity_tier': 'medium'},
    {'label': 'SYN-U17 (Tín đồ Gốm Thanh Hà & Chu Đậu)', 'categories': ['Gốm sứ'], 'provinces': ['Quảng Nam', 'Hải Dương'], 'activities': ['Workshop', 'Mua sắm'], 'min_budget': 200000, 'max_budget': 800000, 'activity_tier': 'medium'},
    {'label': 'SYN-U18 (Yêu thích Trầm hương & Thiền định)', 'categories': ['Hương trầm', 'Đúc đồng'], 'provinces': ['Thừa Thiên Huế'], 'activities': ['Sản phẩm thủ công', 'Workshop'], 'min_budget': 150000, 'max_budget': 900000, 'activity_tier': 'high'},
    {'label': 'SYN-U19 (Sưu tầm Mỹ nghệ Đá & Gỗ)', 'categories': ['Đá mỹ nghệ', 'Điêu khắc gỗ'], 'provinces': ['Đà Nẵng', 'Quảng Nam'], 'activities': ['Mua sắm', 'Workshop'], 'min_budget': 350000, 'max_budget': 1500000, 'activity_tier': 'low'},
    {'label': 'SYN-U20 (Khách du lịch Lụa & Tranh truyền thống)', 'categories': ['Lụa dệt', 'Tranh dân gian'], 'provinces': ['Hà Nội', 'Bắc Ninh', 'An Giang'], 'activities': ['Quà tặng', 'Workshop'], 'min_budget': 200000, 'max_budget': 1200000, 'activity_tier': 'medium'},
    {'label': 'SYN-U21 (Yêu thích Thủ công Bền vững)', 'categories': ['Mây tre', 'Gốm sứ'], 'provinces': ['Đồng Tháp', 'Quảng Nam', 'Hà Nội'], 'activities': ['Workshop', 'Handmade'], 'min_budget': 150000, 'max_budget': 650000, 'activity_tier': 'medium'},
    {'label': 'SYN-U22 (Du khách Miền Bắc đa sở thích)', 'categories': ['Gốm sứ', 'Lụa dệt', 'Tranh dân gian'], 'provinces': ['Miền Bắc'], 'activities': ['Workshop', 'Mua sắm'], 'min_budget': 200000, 'max_budget': 1000000, 'activity_tier': 'high'},
    {'label': 'SYN-U23 (Người mới tìm hiểu Sơn mài & Đúc đồng)', 'categories': ['Sơn mài', 'Đúc đồng'], 'provinces': ['Bình Dương', 'Thừa Thiên Huế'], 'activities': ['Workshop', 'Tham quan'], 'min_budget': 300000, 'max_budget': 1000000, 'activity_tier': 'low'},
    {'label': 'SYN-U24 (Khách quốc tế yêu trải nghiệm thực hành)', 'categories': ['Gốm sứ', 'Hương trầm', 'Tranh dân gian'], 'provinces': ['Hà Nội', 'Thừa Thiên Huế', 'Quảng Nam'], 'activities': ['Workshop', 'Trải nghiệm'], 'min_budget': 200000, 'max_budget': 700000, 'activity_tier': 'high'},
]


@dataclass
class EvalCatalogItem:
    item_id: int
    item_type: str  # 'PRODUCT' or 'WORKSHOP'
    name: str
    category: str
    description: str
    village_id: int
    village_name: str
    province: str
    price: float
    is_eligible: bool = True
    is_synthetic: bool = False
    data_source: str = 'real_mysql'
    stock_or_capacity: int = 10


@dataclass
class EvalUserProfile:
    user_id: int
    label: str
    preferred_categories: list[str]
    preferred_activities: list[str]
    preferred_provinces: list[str]
    min_budget: Optional[float]
    max_budget: Optional[float]
    allow_behavior_personalization: bool = True
    activity_tier: str = 'medium'
    is_synthetic: bool = True
    data_source: str = SYNTHETIC_DATA_SOURCE


@dataclass
class EvalInteractionEvent:
    user_id: int
    item_type: str  # 'PRODUCT' or 'WORKSHOP'
    item_id: int
    action_type: str  # VIEW, SEARCH, CLICK, FAVORITE, ADD_TO_CART, REVIEW, BOOKING, PURCHASE
    created_at: datetime
    rating: Optional[int] = None
    quantity: int = 1
    search_query: str = ''
    is_synthetic: bool = True


@dataclass
class SyntheticDatasetBundle:
    seed: int
    data_source: str
    villages: dict[int, dict[str, Any]]
    products: list[EvalCatalogItem]
    workshops: list[EvalCatalogItem]
    users: list[EvalUserProfile]
    interactions: list[EvalInteractionEvent]
    provenance: dict[str, Any]
    validation_report: dict[str, Any]


def _is_authentic_village(village: CraftVillage) -> bool:
    """Filter out obvious placeholder test villages (e.g., 'ggg', 'vbbbbbbbbbbbbbb')."""
    name = (village.village_name or '').strip()
    if len(name) < 5:
        return False
    # Reject repeated-character gibberish like 'vbbbbbbbbbbbbbb'
    if len(set(name.lower().replace(' ', ''))) <= 3:
        return False
    return True


def _load_real_authentic_catalog() -> tuple[dict[int, dict[str, Any]], list[EvalCatalogItem], list[EvalCatalogItem]]:
    """Read-only snapshot of authentic real villages, eligible products, and eligible workshops."""
    now = timezone.now()
    villages: dict[int, dict[str, Any]] = {}
    for v in CraftVillage.objects.filter(status=CraftVillage.VillageStatus.ACTIVE).order_by('village_id'):
        if not _is_authentic_village(v):
            continue
        villages[v.village_id] = {
            'village_id': v.village_id,
            'village_name': v.village_name,
            'province': v.province or '',
            'is_synthetic': False,
        }

    valid_village_ids = set(villages.keys())

    products: list[EvalCatalogItem] = []
    prod_qs = (
        Product.objects.filter(
            status=Product.ProductStatus.APPROVED,
            village_id__in=valid_village_ids,
            variants__is_active=True,
            variants__inventory__quantity__gt=F('variants__inventory__reserved_quantity'),
        )
        .select_related('village', 'category')
        .distinct()
        .order_by('product_id')
    )
    for p in prod_qs:
        products.append(
            EvalCatalogItem(
                item_id=int(p.product_id),
                item_type='PRODUCT',
                name=p.product_name,
                category=p.category.category_name if p.category_id else '',
                description=(p.description or '')[:240],
                village_id=int(p.village_id),
                village_name=p.village.village_name,
                province=p.village.province or '',
                price=float(p.base_price or 0.0),
                is_eligible=True,
                is_synthetic=False,
                data_source='real_mysql',
                stock_or_capacity=10,
            )
        )

    workshops: list[EvalCatalogItem] = []
    ws_qs = (
        Workshop.objects.filter(
            status=Workshop.WorkshopStatus.APPROVED,
            village_id__in=valid_village_ids,
            sessions__status=WorkshopSession.SessionStatus.OPEN,
            sessions__start_at__gt=now,
            sessions__booked_participants__lt=F('sessions__capacity'),
        )
        .select_related('village', 'category')
        .distinct()
        .order_by('workshop_id')
    )
    for w in ws_qs:
        workshops.append(
            EvalCatalogItem(
                item_id=int(w.workshop_id),
                item_type='WORKSHOP',
                name=w.workshop_name,
                category=w.category.category_name if w.category_id else '',
                description=(w.description or '')[:240],
                village_id=int(w.village_id),
                village_name=w.village.village_name,
                province=w.village.province or '',
                price=float(w.price_per_person or 0.0),
                is_eligible=True,
                is_synthetic=False,
                data_source='real_mysql',
                stock_or_capacity=12,
            )
        )

    return villages, products, workshops


def _find_village_by_keyword(villages: dict[int, dict[str, Any]], keyword: str) -> Optional[dict[str, Any]]:
    kw = keyword.lower().strip()
    for v in villages.values():
        if kw in v['village_name'].lower():
            return v
    return None


def _matches_user_interest(user: EvalUserProfile, item: EvalCatalogItem) -> float:
    """
    Compute latent ground-truth affinity in [0, 1] between a synthetic tourist profile
    and a catalog item (used ONLY for generating realistic synthetic behavior).
    """
    from apps.recommendations.engine import _has_phrase, expand_craft_tokens, normalize_vi, province_matches

    score = 0.0
    norm_cat = normalize_vi(item.category)
    norm_blob = normalize_vi(f'{item.name} {item.category} {item.village_name} {item.description}')

    cat_hit = False
    for pref_cat in user.preferred_categories:
        tokens = expand_craft_tokens([pref_cat])
        if (norm_cat and any(_has_phrase(norm_cat, t) for t in tokens)) or any(
            _has_phrase(norm_blob, t) for t in tokens
        ):
            cat_hit = True
            break
    if cat_hit:
        score += 0.50

    if user.preferred_provinces and province_matches(item.province, user.preferred_provinces):
        score += 0.30

    lo = user.min_budget if user.min_budget is not None else 0.0
    hi = user.max_budget if user.max_budget is not None else float('inf')
    if lo <= item.price <= hi:
        score += 0.20
    elif item.price <= hi * 1.15 and item.price >= lo * 0.85:
        score += 0.07

    return score


def validate_synthetic_dataset(bundle: SyntheticDatasetBundle) -> dict[str, Any]:
    """
    Execute 7-point Data Validation & Quality Control on the generated dataset:
    1. Schema Validation
    2. Relationship Validation
    3. Business Rule Validation
    4. Geographical Validation
    5. Duplicate Detection
    6. Statistical Validation
    7. Recommendation Validation
    """
    issues: list[str] = []
    checks: dict[str, dict[str, Any]] = {}

    all_items = bundle.products + bundle.workshops
    item_map = {(it.item_type, it.item_id): it for it in all_items}
    user_ids = {u.user_id for u in bundle.users}
    village_ids = set(bundle.villages.keys())

    # 1. Schema Validation
    schema_errs = []
    for it in all_items:
        if not it.name or not it.category or not it.province or it.item_id <= 0:
            schema_errs.append(f'Invalid item schema: {it.item_type}:{it.item_id}')
    for u in bundle.users:
        if not u.label or u.user_id <= 0 or not u.preferred_categories:
            schema_errs.append(f'Invalid user schema: {u.user_id}')
    checks['1_schema_validation'] = {'passed': len(schema_errs) == 0, 'error_count': len(schema_errs)}
    issues.extend(schema_errs[:5])

    # 2. Relationship Validation
    rel_errs = []
    for it in all_items:
        if it.village_id not in village_ids:
            rel_errs.append(f'Orphan village_id={it.village_id} on {it.item_type}:{it.item_id}')
    for ev in bundle.interactions:
        if ev.user_id not in user_ids:
            rel_errs.append(f'Orphan user_id={ev.user_id}')
        if (ev.item_type, ev.item_id) not in item_map:
            rel_errs.append(f'Orphan item {ev.item_type}:{ev.item_id}')
    checks['2_relationship_validation'] = {'passed': len(rel_errs) == 0, 'error_count': len(rel_errs)}
    issues.extend(rel_errs[:5])

    # 3. Business Rule Validation
    biz_errs = []
    for it in all_items:
        if it.price <= 0 or not it.is_eligible or it.stock_or_capacity <= 0:
            biz_errs.append(f'Business rule violation on {it.item_type}:{it.item_id}')
    for ev in bundle.interactions:
        if ev.rating is not None and not (1 <= ev.rating <= 5):
            biz_errs.append(f'Invalid rating {ev.rating}')
        if ev.quantity <= 0:
            biz_errs.append(f'Invalid quantity {ev.quantity}')
    checks['3_business_rule_validation'] = {'passed': len(biz_errs) == 0, 'error_count': len(biz_errs)}
    issues.extend(biz_errs[:5])

    # 4. Geographical Validation
    geo_errs = []
    for vid, v in bundle.villages.items():
        if v['province'] not in VERIFIED_VN_PROVINCES:
            geo_errs.append(f'Unverified province {v["province"]!r} on village {vid}')
    checks['4_geographical_validation'] = {'passed': len(geo_errs) == 0, 'error_count': len(geo_errs)}
    issues.extend(geo_errs[:5])

    # 5. Duplicate Detection
    dup_errs = []
    prod_names = [p.name.strip().lower() for p in bundle.products]
    ws_names = [w.name.strip().lower() for w in bundle.workshops]
    if len(prod_names) != len(set(prod_names)):
        dup_errs.append('Duplicate product names detected')
    if len(ws_names) != len(set(ws_names)):
        dup_errs.append('Duplicate workshop names detected')
    fav_pairs = [
        (ev.user_id, ev.item_type, ev.item_id)
        for ev in bundle.interactions
        if ev.action_type == 'FAVORITE'
    ]
    if len(fav_pairs) != len(set(fav_pairs)):
        dup_errs.append('Duplicate (user, item) favorites detected')
    checks['5_duplicate_detection'] = {'passed': len(dup_errs) == 0, 'error_count': len(dup_errs)}
    issues.extend(dup_errs)

    # 6. Statistical Validation
    prod_prices = [p.price for p in bundle.products]
    ws_prices = [w.price for w in bundle.workshops]
    item_pop = Counter((ev.item_type, ev.item_id) for ev in bundle.interactions)
    user_act = Counter(ev.user_id for ev in bundle.interactions)
    pop_vals = list(item_pop.values())
    act_vals = list(user_act.values())
    pop_std = round(statistics.pstdev(pop_vals), 2) if len(pop_vals) > 1 else 0.0
    act_std = round(statistics.pstdev(act_vals), 2) if len(act_vals) > 1 else 0.0
    stat_ok = pop_std > 0.0 and act_std > 0.0
    checks['6_statistical_validation'] = {
        'passed': stat_ok,
        'product_price_vnd': {
            'min': min(prod_prices) if prod_prices else 0,
            'median': statistics.median(prod_prices) if prod_prices else 0,
            'max': max(prod_prices) if prod_prices else 0,
        },
        'workshop_price_vnd': {
            'min': min(ws_prices) if ws_prices else 0,
            'median': statistics.median(ws_prices) if ws_prices else 0,
            'max': max(ws_prices) if ws_prices else 0,
        },
        'item_interaction_std': pop_std,
        'user_activity_std': act_std,
    }

    # 7. Recommendation Validation (each user has >= 2 distinct product items and >= 2 distinct workshop items)
    prod_by_u: dict[int, set[int]] = defaultdict(set)
    ws_by_u: dict[int, set[int]] = defaultdict(set)
    for ev in bundle.interactions:
        if ev.item_type == 'PRODUCT':
            prod_by_u[ev.user_id].add(ev.item_id)
        elif ev.item_type == 'WORKSHOP':
            ws_by_u[ev.user_id].add(ev.item_id)

    prod_ready_users = sum(1 for u in bundle.users if len(prod_by_u[u.user_id]) >= 2)
    ws_ready_users = sum(1 for u in bundle.users if len(ws_by_u[u.user_id]) >= 2)
    rec_ok = prod_ready_users == len(bundle.users) and ws_ready_users == len(bundle.users)
    checks['7_recommendation_validation'] = {
        'passed': rec_ok,
        'users_ready_for_product_eval': prod_ready_users,
        'users_ready_for_workshop_eval': ws_ready_users,
        'total_users': len(bundle.users),
    }

    all_passed = all(c['passed'] for c in checks.values())
    return {
        'all_passed': all_passed,
        'checks': checks,
        'issues': issues,
    }


def build_synthetic_evaluation_dataset(
    *,
    seed: int = 42,
    num_users: int = 24,
) -> SyntheticDatasetBundle:
    """
    Build a reproducible, validated synthetic evaluation dataset in memory:
    - Reuses authentic real MySQL craft villages, products, and workshops (read-only).
    - Supplements realistic Vietnamese craft products and workshops (marked is_synthetic=True).
    - Generates `num_users` diverse tourist profiles (default 24) and logically consistent
      time-stamped interactions with realistic non-uniform popularity distributions.
    """
    rng = random.Random(seed)
    now = timezone.now()

    villages, real_products, real_workshops = _load_real_authentic_catalog()
    real_prod_count = len(real_products)
    real_ws_count = len(real_workshops)

    products = list(real_products)
    workshops = list(real_workshops)

    existing_prod_names = {p.name.strip().lower() for p in products}
    existing_ws_names = {w.name.strip().lower() for w in workshops}

    next_prod_id = max((p.item_id for p in products), default=100) + 1000
    next_ws_id = max((w.item_id for w in workshops), default=100) + 1000

    for spec in SUPPLEMENTAL_PRODUCTS_CATALOG:
        if spec['name'].strip().lower() in existing_prod_names:
            continue
        village = _find_village_by_keyword(villages, spec['village_keyword'])
        if not village:
            continue
        products.append(
            EvalCatalogItem(
                item_id=next_prod_id,
                item_type='PRODUCT',
                name=spec['name'],
                category=spec['category'],
                description=spec['description'],
                village_id=village['village_id'],
                village_name=village['village_name'],
                province=village['province'],
                price=float(spec['price']),
                is_eligible=True,
                is_synthetic=True,
                data_source=SYNTHETIC_DATA_SOURCE,
                stock_or_capacity=int(spec['stock']),
            )
        )
        existing_prod_names.add(spec['name'].strip().lower())
        next_prod_id += 1

    for spec in SUPPLEMENTAL_WORKSHOPS_CATALOG:
        if spec['name'].strip().lower() in existing_ws_names:
            continue
        village = _find_village_by_keyword(villages, spec['village_keyword'])
        if not village:
            continue
        workshops.append(
            EvalCatalogItem(
                item_id=next_ws_id,
                item_type='WORKSHOP',
                name=spec['name'],
                category=spec['category'],
                description=spec['description'],
                village_id=village['village_id'],
                village_name=village['village_name'],
                province=village['province'],
                price=float(spec['price']),
                is_eligible=True,
                is_synthetic=True,
                data_source=SYNTHETIC_DATA_SOURCE,
                stock_or_capacity=int(spec['capacity']),
            )
        )
        existing_ws_names.add(spec['name'].strip().lower())
        next_ws_id += 1

    # Build diverse synthetic user profiles (base 24 archetypes; cycle with slight variation if >24 requested)
    users: list[EvalUserProfile] = []
    target_n = max(1, int(num_users))
    for idx in range(target_n):
        arch = SYNTHETIC_TOURIST_ARCHETYPES[idx % len(SYNTHETIC_TOURIST_ARCHETYPES)]
        uid = 90001 + idx
        suffix = '' if idx < len(SYNTHETIC_TOURIST_ARCHETYPES) else f' #{idx // len(SYNTHETIC_TOURIST_ARCHETYPES) + 1}'
        users.append(
            EvalUserProfile(
                user_id=uid,
                label=f"{arch['label']}{suffix}",
                preferred_categories=list(arch['categories']),
                preferred_activities=list(arch['activities']),
                preferred_provinces=list(arch['provinces']),
                min_budget=float(arch['min_budget']),
                max_budget=float(arch['max_budget']),
                allow_behavior_personalization=True,
                activity_tier=arch['activity_tier'],
                is_synthetic=True,
                data_source=SYNTHETIC_DATA_SOURCE,
            )
        )

    # Assign realistic Zipf-like global popularity priors (a few iconic flagship items get heavy global traffic)
    prod_pop_prior: dict[int, float] = {}
    for rank, p in enumerate(products, start=1):
        # Flagship items in Bát Tràng / Vạn Phúc / Thủy Xuân tend to have higher tourist traffic
        boost = 2.2 if any(k in p.village_name for k in ('Bát Tràng', 'Vạn Phúc', 'Thủy Xuân')) else 1.0
        prod_pop_prior[p.item_id] = boost / (rank ** 0.65)

    ws_pop_prior: dict[int, float] = {}
    for rank, w in enumerate(workshops, start=1):
        boost = 2.2 if any(k in w.village_name for k in ('Bát Tràng', 'Vạn Phúc', 'Thủy Xuân')) else 1.0
        ws_pop_prior[w.item_id] = boost / (rank ** 0.65)

    interactions: list[EvalInteractionEvent] = []
    tier_counts = {'high': (6, 8), 'medium': (4, 6), 'low': (3, 4)}

    for user in users:
        lo_n, hi_n = tier_counts.get(user.activity_tier, (4, 6))
        for item_type, pool, pop_prior in (
            ('PRODUCT', products, prod_pop_prior),
            ('WORKSHOP', workshops, ws_pop_prior),
        ):
            n_distinct = min(len(pool), rng.randint(lo_n, hi_n))
            # Score every item by user's true latent affinity + small popularity & noise factor
            weighted_pool: list[tuple[float, EvalCatalogItem]] = []
            for item in pool:
                aff = _matches_user_interest(user, item)
                pop = pop_prior.get(item.item_id, 0.2)
                # Tourists primarily interact with items matching their craft/region/budget,
                # plus occasional discovery of globally popular items
                prob_weight = (aff ** 2) * 8.0 + pop * 0.45 + rng.uniform(0.01, 0.08)
                weighted_pool.append((prob_weight, item))

            # Sample `n_distinct` items without replacement proportional to prob_weight
            chosen: list[EvalCatalogItem] = []
            remaining = list(weighted_pool)
            for _ in range(n_distinct):
                total_w = sum(w for w, _ in remaining)
                if total_w <= 0:
                    break
                r = rng.uniform(0.0, total_w)
                acc = 0.0
                pick_idx = 0
                for idx_c, (w, _) in enumerate(remaining):
                    acc += w
                    if acc >= r:
                        pick_idx = idx_c
                        break
                chosen.append(remaining.pop(pick_idx)[1])

            # Assign chronological timestamps over the last 75 days
            day_offsets = sorted(rng.sample(range(1, 75), k=len(chosen)), reverse=True)
            favorited_for_user: set[int] = set()

            for step_idx, (item, days_ago) in enumerate(zip(chosen, day_offsets)):
                ts = now - timedelta(days=days_ago, hours=rng.randint(0, 12), minutes=rng.randint(0, 59))
                aff = _matches_user_interest(user, item)

                # Always log initial VIEW
                interactions.append(
                    EvalInteractionEvent(
                        user_id=user.user_id,
                        item_type=item_type,
                        item_id=item.item_id,
                        action_type='VIEW',
                        created_at=ts,
                        is_synthetic=True,
                    )
                )

                # Strong interest -> FAVORITE / PURCHASE or BOOKING / REVIEW
                if aff >= 0.50 or rng.random() < 0.35:
                    if item.item_id not in favorited_for_user:
                        favorited_for_user.add(item.item_id)
                        interactions.append(
                            EvalInteractionEvent(
                                user_id=user.user_id,
                                item_type=item_type,
                                item_id=item.item_id,
                                action_type='FAVORITE',
                                created_at=ts + timedelta(minutes=5),
                                is_synthetic=True,
                            )
                        )

                if aff >= 0.65 or (step_idx >= len(chosen) - 2 and aff >= 0.45):
                    act = 'PURCHASE' if item_type == 'PRODUCT' else 'BOOKING'
                    interactions.append(
                        EvalInteractionEvent(
                            user_id=user.user_id,
                            item_type=item_type,
                            item_id=item.item_id,
                            action_type=act,
                            created_at=ts + timedelta(minutes=15),
                            quantity=rng.randint(1, 2) if item_type == 'PRODUCT' else 1,
                            is_synthetic=True,
                        )
                    )
                    if rng.random() < 0.65:
                        rating = 5 if aff >= 0.75 else 4
                        interactions.append(
                            EvalInteractionEvent(
                                user_id=user.user_id,
                                item_type=item_type,
                                item_id=item.item_id,
                                action_type='REVIEW',
                                created_at=ts + timedelta(hours=24),
                                rating=rating,
                                is_synthetic=True,
                            )
                        )

    provenance = {
        'data_source': SYNTHETIC_DATA_SOURCE,
        'seed': seed,
        'real_villages_reused': len(villages),
        'real_products_reused': real_prod_count,
        'synthetic_products_added': len(products) - real_prod_count,
        'total_products': len(products),
        'real_workshops_reused': real_ws_count,
        'synthetic_workshops_added': len(workshops) - real_ws_count,
        'total_workshops': len(workshops),
        'synthetic_users_generated': len(users),
        'synthetic_interactions_generated': len(interactions),
        'assumptions': [
            'Reuses 12 authentic real CraftVillages plus real approved products and bookable workshops from MySQL (read-only).',
            'Excludes placeholder test villages (name < 5 chars or repeated gibberish).',
            'Generates 24 diverse tourist profiles with realistic Vietnamese craft categories, regions, and VND budgets.',
            'Item popularity follows a skewed Zipf-like prior boosted for iconic villages (Bát Tràng, Vạn Phúc, Thủy Xuân).',
            'All generated users and interactions are strictly in-memory and labeled is_synthetic=True; production MySQL is untouched.',
        ],
    }

    bundle = SyntheticDatasetBundle(
        seed=seed,
        data_source=SYNTHETIC_DATA_SOURCE,
        villages=villages,
        products=products,
        workshops=workshops,
        users=users,
        interactions=interactions,
        provenance=provenance,
        validation_report={},
    )
    bundle.validation_report = validate_synthetic_dataset(bundle)
    return bundle
