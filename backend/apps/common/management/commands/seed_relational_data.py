"""
Idempotent management command to seed complete, relationally linked, realistic
Vietnamese sample data across ALL 34 business tables of LocalCraft without
deleting or overwriting existing records.

Usage:
    python manage.py seed_relational_data
"""

import hashlib
from datetime import date, timedelta
from decimal import Decimal

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import Role, User, UserRole
from apps.artisans.models import ArtisanProfile
from apps.bookings.models import WorkshopBooking
from apps.chatbot.models import ChatMessage, ChatSession, KnowledgeChunk, KnowledgeSource
from apps.moderation.models import SupportRequest
from apps.notifications.models import Notification
from apps.orders.models import Cart, CartItem, Order, OrderItem
from apps.payments.models import Payment, Refund, RefundPolicy
from apps.products.models import (
    Category,
    Inventory,
    Product,
    ProductDetail,
    ProductImage,
    ProductVariant,
)
from apps.recommendations.models import Favorite, UserInteraction, UserPreference
from apps.reviews.models import Review
from apps.stories.models import CraftStory
from apps.villages.models import CraftVillage, CraftVillageDetail
from apps.workshops.models import Workshop, WorkshopDetail, WorkshopSession


class Command(BaseCommand):
    help = 'Seed complete, relationally consistent sample data for all 34 business tables.'

    @transaction.atomic
    def handle(self, *args, **options):
        now = timezone.now()
        self.stdout.write(self.style.MIGRATE_HEADING('=== LocalCraft Relational Sample Data Seeder ==='))

        # =====================================================================
        # 1. ROLES, USERS & USER_ROLES (Tables 1, 2, 3)
        # =====================================================================
        self.stdout.write('1. Ensuring roles, users & user_roles...')
        roles = {}
        for code, name, desc in [
            (Role.RoleCode.TOURIST, 'Du khách', 'Khách du lịch khám phá di sản, mua sắm sản phẩm và đặt workshop.'),
            (Role.RoleCode.CRAFT_VILLAGE, 'Quản lý làng nghề', 'Tài khoản quản lý làng nghề thủ công truyền thống.'),
            (Role.RoleCode.ADMIN, 'Quản trị viên', 'Quản trị viên hệ thống LocalCraft.'),
        ]:
            role_obj, _ = Role.objects.get_or_create(
                role_code=code,
                defaults={'role_name': name, 'description': desc},
            )
            roles[code] = role_obj

        admin_user = User.objects.filter(email='admin@localcraft.vn').first()
        if not admin_user:
            admin_user = User.objects.create_superuser(
                email='admin@localcraft.vn',
                full_name='Quản Trị Viên LocalCraft',
                password='Admin@123456',
                phone='0901234567',
            )

        # Ensure 2 additional realistic tourist users exist
        new_tourists_spec = [
            {
                'email': 'minh.pham@localcraft.vn',
                'full_name': 'Phạm Đức Minh',
                'phone': '0935111222',
                'gender': User.Gender.MALE,
                'birth_date': date(1994, 5, 18),
                'address': 'Số 45 đường Bạch Đằng, Quận Hải Châu, TP. Đà Nẵng',
                'avatar_url': 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=300&q=80',
            },
            {
                'email': 'huong.nguyen@localcraft.vn',
                'full_name': 'Nguyễn Thu Hương',
                'phone': '0938333444',
                'gender': User.Gender.FEMALE,
                'birth_date': date(1996, 9, 24),
                'address': 'Số 112 đường Pasteur, Quận 1, TP. Hồ Chí Minh',
                'avatar_url': 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=300&q=80',
            },
        ]
        for spec in new_tourists_spec:
            u, created = User.objects.get_or_create(
                email=spec['email'],
                defaults={
                    'full_name': spec['full_name'],
                    'phone': spec['phone'],
                    'gender': spec['gender'],
                    'birth_date': spec['birth_date'],
                    'address': spec['address'],
                    'avatar_url': spec['avatar_url'],
                    'status': User.UserStatus.ACTIVE,
                    'email_verified_at': now,
                },
            )
            if created:
                u.set_password('Tourist@123456')
                u.save(update_fields=['password'])
            UserRole.objects.get_or_create(user=u, defaults={'role': roles[Role.RoleCode.TOURIST]})

        u_bao_tourist = User.objects.get(email='baongo2722004@gmail.com')
        u_ha = User.objects.get(email='tourist@localcraft.vn')
        u_an = User.objects.get(email='tourist.le@localcraft.vn')
        u_khai = User.objects.get(email='tourist.tran@localcraft.vn')
        u_minh = User.objects.get(email='minh.pham@localcraft.vn')
        u_huong = User.objects.get(email='huong.nguyen@localcraft.vn')
        all_tourists = [u_bao_tourist, u_ha, u_an, u_khai, u_minh, u_huong]

        # =====================================================================
        # 2. CRAFT VILLAGES & CRAFT_VILLAGE_DETAILS (Tables 5 & 5b)
        # =====================================================================
        self.stdout.write('2. Seeding craft_village_details for all existing villages...')
        villages_by_slug = {v.slug: v for v in CraftVillage.objects.all()}

        village_detail_map = {
            'lang-gom-bat-trang': {
                'tagline': '“Nơi từng khối đất phù sa sông Hồng hóa thành báu vật men ngọc dưới ngọn lửa lò bầu ngàn năm.”',
                'heritage_badge': 'Hơn 700 năm gìn giữ hồn gốm Thăng Long',
                'founded_era': 'Khởi tạo thế kỷ XIV',
                'about_headline': 'Bảy thế kỷ đỏ lửa giữ hồn gốm bên tả ngạn sông Hồng',
                'craft_specialty': 'Gốm vuốt tay, men rạn cổ & men hỏa biến Bát Tràng',
                'craft_specialty_note': 'Tạo hình bàn xoay thủ công, phối men tro trấu tự nhiên và nung lò 1.280°C – 1.300°C.',
                'location_highlight': 'Làng cổ ven đê sông Hồng cách trung tâm Hồ Hoàn Kiếm chỉ 14km về phía Đông Nam.',
                'signature_feature': 'Men rạn tro trấu cổ truyền & men hoàng thổ đắp nổi',
                'signature_feature_note': 'Âm thanh gõ vang trong như chuông, lớp men sâu lắng và càng dùng càng lên nước bóng.',
                'best_visit_time': '08:30 – 16:30 hàng ngày (cuối tuần nhiều xưởng mở lò trải nghiệm)',
                'opening_hours': '08:00 – 18:00',
                'travel_guide': 'Di chuyển khoảng 30 phút bằng xe máy, ô tô hoặc xe buýt tuyến 47A từ bến Long Biên dọc đê sông Hồng.',
                'nearby_landmarks': 'Chợ gốm cổ Bát Tràng • Bảo tàng Gốm Bát Tràng • Lò bầu cổ',
            },
            'bat-trang': {
                'tagline': '“Tinh hoa gốm sứ cổ truyền bên dòng sông Hồng — nơi đất và lửa kể chuyện ngàn năm Thăng Long.”',
                'heritage_badge': 'Di sản văn hóa phi vật thể Quốc gia',
                'founded_era': 'Khởi tạo thế kỷ XIV',
                'about_headline': 'Phục dựng dòng men cổ thời Lý – Trần – Lê trên đất kinh kỳ',
                'craft_specialty': 'Men ngọc thời Lý, men lam cổ & gốm thờ phụng cao cấp',
                'craft_specialty_note': 'Kỹ nghệ vuốt tay nghệ nhân ưu tú, nung củi liên tục 72 giờ trong lò bầu truyền thống.',
                'location_highlight': 'Trung tâm làng cổ Bát Tràng, tiếp giáp sông Hồng và khu du lịch sinh thái Gia Lâm.',
                'signature_feature': 'Men ngọc bích tự nhiên & hoa văn vẽ tay thủ công',
                'signature_feature_note': 'Mỗi sản phẩm là một tác phẩm độc bản có chữ ký triện nghệ nhân dưới đáy bình.',
                'best_visit_time': '08:30 – 16:30 hàng ngày',
                'opening_hours': '08:00 – 18:00',
                'travel_guide': 'Đi qua cầu Chương Dương hoặc cầu Vĩnh Tuy rẽ đường đê Xuân Quan khoảng 14km từ trung tâm Hà Nội.',
                'nearby_landmarks': 'Đình làng Bát Tràng • Xưởng gốm cổ • Phố cổ gốm sứ',
            },
            'van-phuc': {
                'tagline': '“Khung cửi ngàn năm dệt nên những tấm lụa vân mềm mại, óng ả tiếng tăm đất kinh kỳ.”',
                'heritage_badge': 'Hơn 1.000 năm tinh hoa lụa tiến vua',
                'founded_era': 'Khởi tạo thế kỷ IX',
                'about_headline': 'Ngàn năm nhịp thoi đưa trên phố lụa cổ Hà Đông',
                'craft_specialty': 'Dệt lụa vân hoa chìm, gấm & đũi tơ tằm tự nhiên',
                'craft_specialty_note': 'Dệt trên khung cửi truyền thống từ 100% kén tằm tự nhiên, nhuộm thảo mộc lá bàng – củ nâu.',
                'location_highlight': 'Con đường rợp sắc ô truyền thống nằm ngay cửa ngõ Tây Nam thủ đô Hà Nội.',
                'signature_feature': 'Lụa vân hoa văn chìm song hạc, ngũ phúc & sắc nhuộm tự nhiên',
                'signature_feature_note': 'Mát mùa hè, ấm mùa đông, bề mặt ánh tơ nhẹ như mây và bền đẹp theo thời gian.',
                'best_visit_time': '08:30 – 17:00 hàng ngày',
                'opening_hours': '08:00 – 19:00',
                'travel_guide': 'Cách trung tâm Hà Nội 10km theo trục Nguyễn Trãi – Quang Trung hoặc tuyến đường sắt đô thị Cát Linh – Hà Đông.',
                'nearby_landmarks': 'Phố Ô Vạn Phúc • Chùa Vạn Phúc • Đình thờ Tổ nghề A Lã Đê Nương',
            },
            'thuy-xuan': {
                'tagline': '“Lưu giữ sắc màu rực rỡ và hương trầm thảo mộc thanh tịnh xứ Huế qua từng bó hương xòe hoa.”',
                'heritage_badge': 'Hơn 300 năm gìn giữ hồn trầm Cố Đô',
                'founded_era': 'Khởi tạo thế kỷ XVII',
                'about_headline': 'Ba thế kỷ thơm ngát thảo mộc dưới chân đồi Vọng Cảnh',
                'craft_specialty': 'Làm hương trầm dó bầu, hương quế & thảo mộc cung đình',
                'craft_specialty_note': 'Se tay hoàn toàn từ nguyên liệu mộc tự nhiên, pha chế bài thuốc bắc gia truyền không hóa chất.',
                'location_highlight': 'Cung đường sắc màu nổi tiếng nằm trên tuyến tham quan lăng tẩm triều Nguyễn.',
                'signature_feature': 'Bó hương xòe hoa ngũ sắc & hương trầm không cay mắt',
                'signature_feature_note': 'Mỗi bó hương bung xòe như đóa hoa dưới nắng vàng Cố đô, lưu hương ấm áp và thanh khiết.',
                'best_visit_time': '08:00 – 11:30 sáng (nắng đẹp phơi hương)',
                'opening_hours': '07:00 – 18:30',
                'travel_guide': '15 phút đi xe máy hoặc taxi từ Cầu Tràng Tiền theo đường Bùi Thị Xuân rẽ vào Huyền Trân Công Chúa.',
                'nearby_landmarks': 'Đồi Vọng Cảnh • Lăng Tự Đức • Sông Hương',
            },
            'non-nuoc': {
                'tagline': '“Tiếng đục đẽo ngân vang bên chân núi Ngũ Hành, thổi hồn vào từng phiến đá cẩm thạch nguyên khối.”',
                'heritage_badge': 'Hơn 400 năm điêu khắc đá Di sản Quốc gia',
                'founded_era': 'Khởi tạo thế kỷ XVII',
                'about_headline': 'Bốn thế kỷ thổi sinh khí vào đá cẩm thạch Ngũ Hành Sơn',
                'craft_specialty': 'Điêu khắc tượng nghệ thuật, phù điêu & trà cụ đá cẩm thạch',
                'craft_specialty_note': 'Chạm trổ thủ công tỉ mỉ từ phôi đá cẩm thạch tự nhiên, mài bóng gương hoàn toàn bằng tay.',
                'location_highlight': 'Tọa lạc ngay cung đường ven biển kết nối trung tâm TP. Đà Nẵng và Phố cổ Hội An.',
                'signature_feature': 'Tượng đá cẩm thạch ngũ sắc & kỹ thuật đánh bóng soi gương',
                'signature_feature_note': 'Vân đá tự nhiên không trùng lặp hòa quyện cùng đường nét chạm khắc uyển chuyển.',
                'best_visit_time': '07:30 – 17:00 hàng ngày',
                'opening_hours': '07:30 – 18:00',
                'travel_guide': 'Di chuyển khoảng 15 phút từ cầu Rồng Đà Nẵng theo đường Võ Nguyên Giáp – Trường Sa hướng về Hội An.',
                'nearby_landmarks': 'Danh thắng Ngũ Hành Sơn • Bãi biển Non Nước • Chùa Linh Ứng',
            },
            'tuong-binh-hiep': {
                'tagline': '“Chiều sâu 18 lớp sơn ta mài nước hòa quyện ánh xà cừ ngũ sắc đất phương Nam.”',
                'heritage_badge': 'Hơn 300 năm cái nôi sơn mài Nam Bộ',
                'founded_era': 'Khởi tạo thế kỷ XVIII',
                'about_headline': 'Ba thế kỷ kiên nhẫn mài nước làm sáng bừng sơn ta Việt',
                'craft_specialty': 'Tranh sơn mài cẩn ốc, khay trà sơn ta & đồ mỹ nghệ dát vàng',
                'craft_specialty_note': 'Ủ sơn trong buồng kín ẩm và mài nước hoàn toàn bằng tay qua hơn 25 công đoạn công phu.',
                'location_highlight': 'Cách trung tâm TP. Hồ Chí Minh 35km, thuận tiện du lịch trải nghiệm thủ công cuối tuần.',
                'signature_feature': 'Kỹ thuật cẩn vỏ trứng & khảm xà cừ phản quang đa tầng',
                'signature_feature_note': 'Độ bóng gương sâu bền màu hàng chục năm, mỗi bức tranh là một kiệt tác độc bản.',
                'best_visit_time': '08:30 – 16:30 (Thứ 2 – Chủ nhật)',
                'opening_hours': '08:00 – 17:30',
                'travel_guide': 'Di chuyển khoảng 50 phút từ TP. Hồ Chí Minh theo Quốc lộ 13 về Thủ Dầu Một rẽ vào Hồ Văn Cống.',
                'nearby_landmarks': 'Chùa Hội Khánh • Đình Tương Bình Hiệp • Khu du lịch Đại Nam',
            },
        }
        for slug, v_obj in villages_by_slug.items():
            detail_vals = village_detail_map.get(slug, village_detail_map['bat-trang'])
            CraftVillageDetail.objects.update_or_create(
                village=v_obj,
                defaults=detail_vals,
            )

        v_bt_1 = villages_by_slug['lang-gom-bat-trang']
        v_bt_3 = villages_by_slug['bat-trang']
        v_vp = villages_by_slug['van-phuc']
        v_tx = villages_by_slug['thuy-xuan']
        v_nn = villages_by_slug['non-nuoc']
        v_tbh = villages_by_slug['tuong-binh-hiep']

        # =====================================================================
        # 3. ARTISAN PROFILES (Table 4)
        # =====================================================================
        self.stdout.write('3. Ensuring artisan_profiles across all villages...')
        new_artisans_spec = [
            (
                v_vp,
                'Nghệ nhân Đỗ Thị Thu',
                'https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=400&q=80',
                'Hơn 28 năm gắn bó với kỹ nghệ nhuộm thảo mộc từ củ nâu, lá bàng và chàm tự nhiên trên nền lụa tơ tằm Vạn Phúc.',
                28,
            ),
            (
                v_tx,
                'Nghệ nhân Lê Thị Hòa',
                'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=400&q=80',
                'Truyền nhân đời thứ 3 phục dựng hương quế Trà My và bài thuốc bắc cung đình Huế không hóa chất.',
                26,
            ),
            (
                v_nn,
                'Nghệ nhân Trần Thanh Hải',
                'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=400&q=80',
                'Chuyên gia chế tác trà cụ, phù điêu và vật phẩm phong thủy từ đá cẩm thạch ngũ sắc tại làng đá Non Nước.',
                24,
            ),
            (
                v_tbh,
                'Nghệ nhân Trương Quan Tịnh',
                'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=400&q=80',
                'Nghệ nhân gạo cội hơn 38 năm giữ lửa sơn ta truyền thống, cẩn vỏ trứng và dát vàng quỳ Tương Bình Hiệp.',
                38,
            ),
        ]
        artisans_by_name = {}
        for v_obj, d_name, avt, bio, exp in new_artisans_spec:
            a_obj, _ = ArtisanProfile.objects.get_or_create(
                display_name=d_name,
                village=v_obj,
                defaults={
                    'avatar_url': avt,
                    'bio': bio,
                    'experience_years': exp,
                    'verification_status': ArtisanProfile.VerificationStatus.APPROVED,
                },
            )
            artisans_by_name[d_name] = a_obj

        a_nn_buu = ArtisanProfile.objects.filter(village=v_nn, display_name__icontains='Bửu').first() or artisans_by_name['Nghệ nhân Trần Thanh Hải']
        a_nn_hai = artisans_by_name['Nghệ nhân Trần Thanh Hải']
        a_vp_hung = ArtisanProfile.objects.filter(village=v_vp).order_by('artisan_id').first()
        a_vp_thu = artisans_by_name['Nghệ nhân Đỗ Thị Thu']
        a_tx_hoa = artisans_by_name['Nghệ nhân Lê Thị Hòa']
        a_tbh_cuong = ArtisanProfile.objects.filter(village=v_tbh).order_by('artisan_id').first()
        a_tbh_tinh = artisans_by_name['Nghệ nhân Trương Quan Tịnh']

        # =====================================================================
        # 4. CATEGORIES (Table 6 — with real parent/child hierarchy)
        # =====================================================================
        self.stdout.write('4. Seeding categories & hierarchical subcategories...')
        cats = {c.slug: c for c in Category.objects.all()}

        cat_stone, _ = Category.objects.update_or_create(
            slug='stone',
            defaults={
                'parent_category': None,
                'category_name': 'Điêu khắc Đá mỹ nghệ',
                'description': 'Tượng đá cẩm thạch, phù điêu và vật phẩm trà cụ điêu khắc thủ công Non Nước.',
                'status': Category.CategoryStatus.ACTIVE,
            },
        )
        cats['stone'] = cat_stone

        subcategories_spec = [
            ('gom-tra-dao', 'Ấm chén & Trà cụ Gốm', 'pottery', 'Ấm tử sa, bộ ấm chén men rạn cổ và trà cụ vuốt tay Bát Tràng.'),
            ('binh-gom-trung-bay', 'Bình hoa & Gốm trưng bày', 'pottery', 'Bình men ngọc, bình hỏa biến và đĩa gốm đắp nổi trang trí không gian.'),
            ('khan-lua-to-tam', 'Khăn lụa & Đũi tơ tằm', 'silk', 'Khăn choàng lụa vân, đũi tơ tằm nhuộm thảo mộc tự nhiên Vạn Phúc.'),
            ('tuong-da-my-nghe', 'Tượng đá & Vật phẩm Phong thủy', 'stone', 'Tượng điêu khắc cẩm thạch nguyên khối chạm trổ tinh xảo tại Ngũ Hành Sơn.'),
        ]
        for s_slug, s_name, parent_slug, s_desc in subcategories_spec:
            sub_obj, _ = Category.objects.update_or_create(
                slug=s_slug,
                defaults={
                    'parent_category': cats[parent_slug],
                    'category_name': s_name,
                    'description': s_desc,
                    'status': Category.CategoryStatus.ACTIVE,
                },
            )
            cats[s_slug] = sub_obj

        # =====================================================================
        # 5. PRODUCTS, IMAGES, VARIANTS, INVENTORY & PRODUCT_DETAILS (Tables 8..11 + 8b)
        # =====================================================================
        self.stdout.write('5. Seeding products, product_images, product_variants, inventory & product_details...')
        new_products_spec = [
            {
                'slug': 'tuong-phat-quan-am-da-cam-thach-non-nuoc',
                'village': v_nn,
                'artisan': a_nn_buu,
                'category': cats['tuong-da-my-nghe'],
                'product_name': 'Tượng Quan Âm Đá Cẩm Thạch Trắng Non Nước',
                'description': 'Điêu khắc thủ công nguyên khối từ đá cẩm thạch trắng Ngũ Hành Sơn, diện tượng từ bi thanh thoát, bề mặt đánh bóng gương tự nhiên.',
                'base_price': Decimal('3450000.00'),
                'cover_image_url': 'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=900&q=80',
                'gallery': [
                    'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1518998053901-5348d3961a04?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1507643179773-3e975d7ac515?auto=format&fit=crop&w=900&q=80',
                ],
                'variants': [
                    ('NN-STN-001', 'Cẩm thạch trắng (Cao 30cm)', 'Trắng vân mây', 'Cao 30cm', {'chat_lieu': 'Đá cẩm thạch nguyên khối', 'hoan_thien': 'Mài bóng gương'}, Decimal('3450000.00'), 4200, 12, 1),
                    ('NN-STN-002', 'Cẩm thạch ngọc xanh (Cao 40cm)', 'Xanh ngọc tự nhiên', 'Cao 40cm', {'chat_lieu': 'Đá cẩm thạch xanh', 'hoan_thien': 'Mài bóng gương'}, Decimal('4850000.00'), 6800, 6, 0),
                ],
            },
            {
                'slug': 'bo-tra-cu-da-cam-thach-ngu-sac-non-nuoc',
                'village': v_nn,
                'artisan': a_nn_hai,
                'category': cats['stone'],
                'product_name': 'Bộ Trà Cụ Đá Cẩm Thạch Ngũ Sắc Non Nước',
                'description': 'Khay trà kèm 1 ấm và 6 chén tiện thủ công từ phiến đá cẩm thạch ngũ sắc tự nhiên, giữ nhiệt ổn định và tôn trọn vị trà cổ thụ.',
                'base_price': Decimal('1850000.00'),
                'cover_image_url': 'https://images.unsplash.com/photo-1518998053901-5348d3961a04?auto=format&fit=crop&w=900&q=80',
                'gallery': [
                    'https://images.unsplash.com/photo-1518998053901-5348d3961a04?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=900&q=80',
                ],
                'variants': [
                    ('NN-TEA-001', 'Bộ 6 chén + Khay tròn 28cm', 'Ngũ sắc tự nhiên', 'Đk 28cm', {'so_mon': '8 món', 'xuat_xu': 'Non Nước, Đà Nẵng'}, Decimal('1850000.00'), 3500, 15, 1),
                    ('NN-TEA-002', 'Bộ 6 chén + Khay chữ nhật 36cm', 'Vân hồng ngọc', '36×22cm', {'so_mon': '8 món', 'xuat_xu': 'Non Nước, Đà Nẵng'}, Decimal('2150000.00'), 4100, 9, 0),
                ],
            },
            {
                'slug': 'khan-choang-dui-to-tam-nhuom-cu-nau',
                'village': v_vp,
                'artisan': a_vp_thu,
                'category': cats['khan-lua-to-tam'],
                'product_name': 'Khăn Choàng Đũi Tơ Tằm Nhuộm Củ Nâu Vạn Phúc',
                'description': 'Sợi đũi tơ tằm se tay mộc mạc dệt trên khung cửi cổ Vạn Phúc, nhuộm sắc nâu trầm sang trọng từ củ nâu rừng và lá bàng tự nhiên.',
                'base_price': Decimal('1150000.00'),
                'cover_image_url': 'https://images.unsplash.com/photo-1617050318658-a9a3175e34cb?auto=format&fit=crop&w=900&q=80',
                'gallery': [
                    'https://images.unsplash.com/photo-1617050318658-a9a3175e34cb?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1607344645866-009c320b5ab8?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1528459801416-a9e53bbf4e17?auto=format&fit=crop&w=900&q=80',
                ],
                'variants': [
                    ('VP-DUI-001', 'Nâu củ nâu (190x70cm)', 'Nâu trầm thảo mộc', '190×70cm', {'chat_lieu': '100% Đũi tơ tằm', 'nhuom': 'Củ nâu tự nhiên'}, Decimal('1150000.00'), 180, 22, 1),
                    ('VP-DUI-002', 'Vàng lá bàng (200x85cm)', 'Vàng rêu tự nhiên', '200×85cm', {'chat_lieu': '100% Đũi tơ tằm', 'nhuom': 'Lá bàng tự nhiên'}, Decimal('1350000.00'), 210, 14, 0),
                ],
            },
            {
                'slug': 'tranh-son-mai-hoa-sen-can-vo-trung',
                'village': v_tbh,
                'artisan': a_tbh_tinh,
                'category': cats['lacquer'],
                'product_name': 'Tranh Sơn Mài Hoa Sen Cẩn Vỏ Trứng Tương Bình Hiệp',
                'description': 'Tác phẩm sơn ta 18 lớp mài nước thủ công trên vóc gỗ lõi, cẩn vỏ trứng vịt đồng tạo sắc trắng ngà hoa sen kết hợp lá vàng quỳ tinh tế.',
                'base_price': Decimal('2650000.00'),
                'cover_image_url': 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=900&q=80',
                'gallery': [
                    'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1579783902614-a3fb3927b675?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1513519245088-0e12902e5a38?auto=format&fit=crop&w=900&q=80',
                ],
                'variants': [
                    ('TB-ART-001', 'Khung gỗ gụ 40x60cm', 'Đen cánh gián – Vàng quỳ', '40×60cm', {'ky_thuat': 'Cẩn vỏ trứng & Dát vàng', 'so_lop_son': '18 lớp sơn ta'}, Decimal('2650000.00'), 2400, 8, 1),
                    ('TB-ART-002', 'Khung đại 60x90cm', 'Đen cánh gián – Xà cừ', '60×90cm', {'ky_thuat': 'Cẩn xà cừ & Vỏ trứng', 'so_lop_son': '20 lớp sơn ta'}, Decimal('4200000.00'), 4100, 4, 0),
                ],
            },
            {
                'slug': 'ong-huong-que-tu-nhien-thuy-xuan',
                'village': v_tx,
                'artisan': a_tx_hoa,
                'category': cats['craft'],
                'product_name': 'Ống Hương Quế Trà My Sấy Nắng Thủy Xuân',
                'description': 'Bột vỏ quế rừng Trà My xay mịn kết dính bằng nhựa bời lời mộc, se tay trên chân tăm tre nhuộm ngũ sắc và hong nắng tự nhiên xứ Huế.',
                'base_price': Decimal('180000.00'),
                'cover_image_url': 'https://images.unsplash.com/photo-1515377905703-c4788e51af15?auto=format&fit=crop&w=900&q=80',
                'gallery': [
                    'https://images.unsplash.com/photo-1515377905703-c4788e51af15?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1506806732259-39c2d0268443?auto=format&fit=crop&w=900&q=80',
                ],
                'variants': [
                    ('TX-QUE-001', 'Ống tre 80 nén (21cm)', 'Nâu quế mộc', '21cm · 80 nén', {'nguyen_lieu': '100% Quế rừng & Bời lời', 'thoi_gian_chay': '35 phút/nén'}, Decimal('180000.00'), 240, 85, 2),
                    ('TX-QUE-002', 'Hộp quà 200 nén + Đế gốm', 'Đỏ ngũ sắc', '21cm · 200 nén', {'nguyen_lieu': '100% Quế rừng & Bời lời', 'kem_theo': 'Đế đốt gốm'}, Decimal('390000.00'), 560, 40, 0),
                ],
            },
        ]

        created_variants = {}
        for p_spec in new_products_spec:
            prod, _ = Product.objects.get_or_create(
                slug=p_spec['slug'],
                defaults={
                    'village': p_spec['village'],
                    'artisan': p_spec['artisan'],
                    'category': p_spec['category'],
                    'product_name': p_spec['product_name'],
                    'description': p_spec['description'],
                    'base_price': p_spec['base_price'],
                    'cover_image_url': p_spec['cover_image_url'],
                    'status': Product.ProductStatus.APPROVED,
                    'published_at': now - timedelta(days=15),
                },
            )
            for idx_img, img_url in enumerate(p_spec['gallery']):
                ProductImage.objects.update_or_create(
                    product=prod,
                    image_url=img_url,
                    defaults={
                        'is_primary': idx_img == 0,
                        'display_order': idx_img,
                        'alt_text': f'{prod.product_name} - Góc nhìn {idx_img + 1}',
                    },
                )
            for sku, v_name, color, size, attrs, price, weight, qty, res_qty in p_spec['variants']:
                var_obj, _ = ProductVariant.objects.update_or_create(
                    sku=sku,
                    defaults={
                        'product': prod,
                        'variant_name': v_name,
                        'color': color,
                        'size': size,
                        'attributes': attrs,
                        'price': price,
                        'weight_gram': weight,
                        'is_active': True,
                    },
                )
                Inventory.objects.update_or_create(
                    variant=var_obj,
                    defaults={'quantity': qty, 'reserved_quantity': res_qty},
                )
                created_variants[sku] = var_obj

        # Backfill missing ProductImages for existing products that currently have 0 images
        pottery_fallbacks = [
            'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=900&q=80',
            'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=900&q=80',
            'https://images.unsplash.com/photo-1615486511484-92e172cc4fe0?auto=format&fit=crop&w=900&q=80',
        ]
        for prod in Product.objects.all():
            if prod.images.count() == 0:
                urls = []
                if prod.cover_image_url:
                    urls.append(prod.cover_image_url)
                for fb in pottery_fallbacks:
                    if fb not in urls and len(urls) < 3:
                        urls.append(fb)
                for idx_img, img_url in enumerate(urls):
                    ProductImage.objects.update_or_create(
                        product=prod,
                        image_url=img_url,
                        defaults={
                            'is_primary': idx_img == 0,
                            'display_order': idx_img,
                            'alt_text': f'{prod.product_name} - Ảnh {idx_img + 1}',
                        },
                    )

        # Seed 1-to-1 ProductDetail for ALL products in database
        detail_templates = {
            'pottery': {
                'craft_subtitle': 'GỐM SỨ VUỐT TAY TRUYỀN THỐNG',
                'gift_packaging_note': 'Đã bao gồm hộp quà giấy dó cao cấp & thẻ chứng nhận nguồn gốc làng nghề',
                'artisan_craft_note': 'Mỗi tác phẩm mang sắc độ men tro củi và mạng vân rạn hoàn toàn độc nhất vô nhị.',
                'shipping_note': 'Giao hàng chống sốc 5 lớp, bảo hiểm vỡ 100% toàn quốc',
                'variant_option_label': 'Phiên bản dáng & Men gốm:',
                'specs_tab_label': 'Thông số tác phẩm',
                'process_tab_label': 'Quy trình nung củi',
                'care_tab_label': 'Gìn giữ cốt gốm',
                'specifications': [
                    {'icon': 'material', 'label': 'CHẤT LIỆU XƯƠNG GỐM', 'title': 'Đất sét phù sa sông Hồng lọc lắng', 'detail': 'Phối men tro trấu và đá vôi tự nhiên tạo chiều sâu màu sắc cổ điển.'},
                    {'icon': 'flame', 'label': 'NHIỆT ĐỘ NUNG KHỬ', 'title': '1.280°C liên tục trong 36 – 72 giờ', 'detail': 'Nung khử sâu giúp xương gốm đanh chắc, gõ vang trong như chuông.'},
                    {'icon': 'hand', 'label': 'PHƯƠNG THỨC TẠO TÁC', 'title': 'Vuốt tay 100% trên bàn xoay', 'detail': 'Từng đường nét và hoa văn được nghệ nhân hoàn thiện thủ công.'},
                    {'icon': 'origin', 'label': 'XUẤT XỨ DI SẢN', 'title': 'Làng gốm Bát Tràng, Gia Lâm, Hà Nội', 'detail': 'Hơn 700 năm lịch sử tinh hoa gốm sứ đất kinh kỳ.'},
                ],
                'crafting_steps': [
                    {'step': '01', 'title': 'Lọc lắng & ủ đất phù sa', 'duration': '7 ngày', 'description': 'Loại bỏ tạp chất qua 4 bể lắng và nhào luyện thủ công cho độ dẻo mịn.'},
                    {'step': '02', 'title': 'Vuốt tay tạo dáng trên bàn xoay', 'duration': '2 – 4 giờ', 'description': 'Nghệ nhân tạo hình hoàn toàn bằng cảm nhận bàn tay không dùng khuôn ép.'},
                    {'step': '03', 'title': 'Tráng men tro & vẽ lam cổ', 'duration': '1 – 2 ngày', 'description': 'Phủ men tro trấu tự nhiên tạo hiệu ứng rạn hoặc hỏa biến.'},
                    {'step': '04', 'title': 'Nung lò 1.280°C & kiểm định', 'duration': '48 giờ', 'description': 'Canh nhiệt liên tục và hạ nguội tự nhiên trước khi đóng triện.'},
                ],
                'care_guides': [
                    {'title': 'Lau sạch bằng khăn mềm & nước ấm', 'description': 'Tránh dùng cọ sắt hoặc hóa chất tẩy mạnh làm xước lớp men ngọc.', 'do_note': 'Vệ sinh nhẹ định kỳ'},
                    {'title': 'Tráng nước ấm trước khi pha trà', 'description': 'Hạn chế sốc nhiệt đột ngột giúp bảo toàn độ bền xương gốm hàng chục năm.', 'do_note': 'Giữ trọn hương trà & độ bóng men'},
                ],
                'heritage_metrics': [
                    {'value': '700+ Năm', 'label': 'Di sản gốm cổ Bát Tràng'},
                    {'value': '1.280°C', 'label': 'Nhiệt độ nung khử chuẩn mực'},
                ],
            },
            'silk': {
                'craft_subtitle': 'LỤA TƠ TẰM DỆT TAY CỔ TRUYỀN',
                'gift_packaging_note': 'Kèm hộp giấy mỹ thuật ép kim & túi vải lanh bảo quản lụa',
                'artisan_craft_note': 'Dệt thủ công 100% tơ tằm tự nhiên, nhuộm sắc tố thảo mộc dịu nhẹ với làn da.',
                'shipping_note': 'Giao hàng hộp quà chống ẩm toàn quốc',
                'variant_option_label': 'Màu nhuộm & Khổ khăn:',
                'specs_tab_label': 'Thông số tác phẩm',
                'process_tab_label': 'Quy trình dệt tơ',
                'care_tab_label': 'Bảo quản lụa tơ',
                'specifications': [
                    {'icon': 'material', 'label': 'CHẤT LIỆU SỢI', 'title': '100% Tơ tằm tự nhiên Vạn Phúc', 'detail': 'Rút tơ từ kén tằm loại 1, giàu sericin giúp bề mặt mềm mịn thoáng khí.'},
                    {'icon': 'flame', 'label': 'KỸ THUẬT NHUỘM', 'title': 'Nhuộm thảo mộc củ nâu & lá bàng', 'detail': 'Bền màu tự nhiên, không hóa chất công nghiệp, thân thiện làn da nhạy cảm.'},
                    {'icon': 'origin', 'label': 'XUẤT XỨ DI SẢN', 'title': 'Phường Vạn Phúc, Hà Đông, Hà Nội', 'detail': 'Làng lụa cổ hơn 1.000 năm nổi danh dệt lụa tiến vua.'},
                ],
                'crafting_steps': [
                    {'step': '01', 'title': 'Tuyển chọn kén tằm loại 1', 'duration': '2 ngày', 'description': 'Phân loại kén chín vàng đều sợi trước khi ươm tơ.'},
                    {'step': '02', 'title': 'Ươm tơ & mắc khung cửi', 'duration': '3 ngày', 'description': 'Rút sợi tơ mộc và căn chỉnh độ căng từng sợi dọc.'},
                    {'step': '03', 'title': 'Dệt lụa vân hoa văn chìm', 'duration': '2 ngày / khăn', 'description': 'Đưa thoi đều tay tạo hoa văn chìm ánh tơ sang trọng.'},
                    {'step': '04', 'title': 'Nhuộm thảo mộc & se tua biên', 'duration': '3 ngày', 'description': 'Nhúng nhuộm nhiều lượt và phơi gió bóng râm tự nhiên.'},
                ],
                'care_guides': [
                    {'title': 'Giặt tay nước lạnh với dầu gội dịu nhẹ', 'description': 'Không vắt xoắn mạnh để bảo vệ cấu trúc sợi tơ tự nhiên.', 'do_note': 'Tránh bột giặt tẩy mạnh'},
                    {'title': 'Phơi bóng râm & ủi hơi nước mặt trái', 'description': 'Đặt bàn là chế độ Silk (110°C) khi khăn còn hơi ẩm.', 'do_note': 'Giữ màu thảo mộc bền lâu'},
                ],
                'heritage_metrics': [
                    {'value': '1.000+ Năm', 'label': 'Tinh hoa lụa cổ Vạn Phúc'},
                    {'value': '100% Tơ tằm', 'label': 'Không pha sợi tổng hợp'},
                ],
            },
            'lacquer': {
                'craft_subtitle': 'SƠN MÀI CẨN ỐC NAM BỘ',
                'gift_packaging_note': 'Bao gồm hộp gỗ lót nhung cao cấp & chứng thư nghệ nhân',
                'artisan_craft_note': 'Ủ ẩm 18 lớp sơn ta nguyên chất và mài nước thủ công tạo chiều sâu phản quang độc bản.',
                'shipping_note': 'Đóng kiện chống va đập có bảo hiểm vận chuyển',
                'variant_option_label': 'Kích thước & Phiên bản khảm:',
                'specs_tab_label': 'Thông số tác phẩm',
                'process_tab_label': 'Quy trình mài nước',
                'care_tab_label': 'Gìn giữ sơn mài',
                'specifications': [
                    {'icon': 'material', 'label': 'CỐT VÓC & SƠN TA', 'title': 'Gỗ lõi xử lý chống cong vênh & Nhựa sơn ta', 'detail': 'Bó vải màn, hom đất phù sa và phủ nhựa sơn ta tự nhiên.'},
                    {'icon': 'flame', 'label': 'SỐ LỚP Ủ & MÀI', 'title': '18 lớp sơn ủ buồng ẩm suốt 45 ngày', 'detail': 'Mài nước bằng đá gan gà làm nổi bật ánh xà cừ và vỏ trứng.'},
                    {'icon': 'origin', 'label': 'XUẤT XỨ DI SẢN', 'title': 'Tương Bình Hiệp, Thủ Dầu Một, Bình Dương', 'detail': 'Cái nôi hơn 300 năm của nghệ thuật sơn mài miền Nam.'},
                ],
                'crafting_steps': [
                    {'step': '01', 'title': 'Làm vóc gỗ & bó vải hom đất', 'duration': '10 ngày', 'description': 'Gia cố cốt gỗ bằng vải màn và đất phù sa trộn sơn sống.'},
                    {'step': '02', 'title': 'Cẩn vỏ trứng & khảm ốc xà cừ', 'duration': '6 ngày', 'description': 'Tạo hình họa tiết hoa sen và phong cảnh bằng vỏ trứng, trai biển.'},
                    {'step': '03', 'title': 'Thế 18 lớp sơn & ủ kín ẩm', 'duration': '25 ngày', 'description': 'Phủ nhiều tầng sơn cánh gián trong phòng ẩm 80%.'},
                    {'step': '04', 'title': 'Mài nước & đánh bóng gương', 'duration': '5 ngày', 'description': 'Mài dưới dòng nước sạch để lộ sắc vàng quỳ và ánh xà cừ.'},
                ],
                'care_guides': [
                    {'title': 'Lau bằng khăn mềm ẩm', 'description': 'Không dùng cồn hay dung môi tẩy rửa mạnh lên mặt sơn bóng.', 'do_note': 'Giữ độ bóng gương bền bỉ'},
                    {'title': 'Tránh nắng gắt kéo dài', 'description': 'Trưng bày nơi khô thoáng giúp cốt vóc gỗ ổn định hàng chục năm.', 'do_note': 'Không đặt trực tiếp vật đang sôi'},
                ],
                'heritage_metrics': [
                    {'value': '300+ Năm', 'label': 'Di sản sơn mài Tương Bình Hiệp'},
                    {'value': '18 Lớp sơn', 'label': 'Ủ ẩm & mài nước thủ công'},
                ],
            },
            'craft': {
                'craft_subtitle': 'HƯƠNG TRẦM THẢO MỘC CỐ ĐÔ',
                'gift_packaging_note': 'Kèm hộp bảo quản giữ tinh dầu & thẻ bài thuốc thảo mộc',
                'artisan_craft_note': 'Se tay 100% từ trầm dó bầu, quế Trà My và keo bời lời tự nhiên — không hóa chất.',
                'shipping_note': 'Đóng gói chống ẩm 2 lớp giao toàn quốc',
                'variant_option_label': 'Quy cách hộp & Số lượng nén:',
                'specs_tab_label': 'Thông số tác phẩm',
                'process_tab_label': 'Quy trình se hương',
                'care_tab_label': 'Bảo quản hương trầm',
                'specifications': [
                    {'icon': 'material', 'label': 'THÀNH PHẦN', 'title': 'Trầm dó bầu, Quế Trà My & Thảo quả', 'detail': '100% nguyên liệu thảo mộc tự nhiên, không chất tạo mùi hay cuốn tàn.'},
                    {'icon': 'flame', 'label': 'THỜI GIAN CHÁY', 'title': '30 – 45 phút · Khói thanh dịu', 'detail': 'Tỏa hương ấm nhẹ thư giãn, không gây cay mắt trong phòng kín.'},
                    {'icon': 'origin', 'label': 'XUẤT XỨ DI SẢN', 'title': 'Phường Thủy Xuân, TP. Huế', 'detail': 'Làng hương truyền thống hơn 300 năm bên dòng sông Hương.'},
                ],
                'crafting_steps': [
                    {'step': '01', 'title': 'Sơ chế trầm hương & quế rừng', 'duration': '3 ngày', 'description': 'Phơi khô nguyên liệu tự nhiên rồi nghiền thành bột mịn.'},
                    {'step': '02', 'title': 'Phối trộn bài thảo mộc cung đình', 'duration': '1 ngày', 'description': 'Hòa bột thảo mộc với vỏ bời lời theo tỷ lệ gia truyền.'},
                    {'step': '03', 'title': 'Se hương thủ công trên tăm tre', 'duration': 'Thủ công từng nén', 'description': 'Lăn đều tay cho nén hương tròn chắc, cháy liền mạch.'},
                    {'step': '04', 'title': 'Xòe hoa phơi nắng xứ Huế', 'duration': '2 – 3 nắng', 'description': 'Hong khô tự nhiên dưới ánh nắng miền Trung giữ trọn tinh dầu.'},
                ],
                'care_guides': [
                    {'title': 'Đậy kín nắp sau mỗi lần dùng', 'description': 'Tránh ẩm không khí để hương bắt lửa đều và thơm đậm.', 'do_note': 'Bảo quản nơi khô thoáng'},
                    {'title': 'Dùng lư đốt hoặc đế gốm cách nhiệt', 'description': 'Thắp nơi thoáng nhẹ, tránh gió quạt thổi trực tiếp.', 'do_note': 'An toàn cho bàn trà & không gian thiền'},
                ],
                'heritage_metrics': [
                    {'value': '300+ Năm', 'label': 'Làng hương tiến vua Thủy Xuân'},
                    {'value': '100% Mộc', 'label': 'Không hóa chất tạo mùi'},
                ],
            },
            'stone': {
                'craft_subtitle': 'ĐIÊU KHẮC ĐÁ CẨM THẠCH NGUYÊN KHỐI',
                'gift_packaging_note': 'Đóng kiện gỗ xốp chống chấn động kèm giấy chứng nhận nguồn đá Non Nước',
                'artisan_craft_note': 'Chạm trổ thủ công từ khối đá cẩm thạch tự nhiên, đường vân đá là duy nhất không trùng lặp.',
                'shipping_note': 'Vận chuyển kiện gỗ an toàn có bảo hiểm toàn quốc',
                'variant_option_label': 'Chất đá & Kích thước tác phẩm:',
                'specs_tab_label': 'Thông số tác phẩm',
                'process_tab_label': 'Quy trình điêu khắc',
                'care_tab_label': 'Bảo quản đá cẩm thạch',
                'specifications': [
                    {'icon': 'material', 'label': 'CHẤT LIỆU ĐÁ', 'title': 'Đá cẩm thạch tự nhiên nguyên khối', 'detail': 'Tuyển chọn phôi đá mịn thớ, không rạn nứt ngầm, vân đá sắc nét.'},
                    {'icon': 'hand', 'label': 'KỸ THUẬT CHẾ TÁC', 'title': 'Đục tạo khối & chạm chi tiết thủ công', 'detail': 'Hoàn thiện diện tượng, nếp áo và đường nét bởi nghệ nhân trên 20 năm nghề.'},
                    {'icon': 'flame', 'label': 'HOÀN THIỆN BỀ MẶT', 'title': 'Mài nước 7 cấp độ & đánh bóng gương', 'detail': 'Bề mặt mát mịn, sáng bóng tự nhiên không phủ sơn hóa học.'},
                    {'icon': 'origin', 'label': 'XUẤT XỨ DI SẢN', 'title': 'Làng đá mỹ nghệ Non Nước, Ngũ Hành Sơn, Đà Nẵng', 'detail': 'Di sản văn hóa phi vật thể Quốc gia hơn 400 năm tuổi.'},
                ],
                'crafting_steps': [
                    {'step': '01', 'title': 'Tuyển phôi đá cẩm thạch nguyên khối', 'duration': '2 ngày', 'description': 'Kiểm tra âm vang và thớ vân tự nhiên đảm bảo đá đặc chắc.'},
                    {'step': '02', 'title': 'Phá thô & tạo dáng cân đối', 'duration': '3 – 5 ngày', 'description': 'Định hình tỷ lệ tổng thể của tượng hoặc bộ trà cụ.'},
                    {'step': '03', 'title': 'Chạm khắc tinh xảo từng đường nét', 'duration': '5 – 10 ngày', 'description': 'Tỉa chi tiết hoa văn, diện tượng mềm mại giàu thần thái.'},
                    {'step': '04', 'title': 'Mài nước nhiều cấp & đánh bóng gương', 'duration': '2 ngày', 'description': 'Mài nhẵn dưới dòng nước sạch để lộ sắc vân đá tự nhiên rực rỡ.'},
                ],
                'care_guides': [
                    {'title': 'Lau bụi bằng khăn cotton mềm', 'description': 'Chỉ dùng nước sạch lau nhẹ, tránh dung dịch có tính axit mạnh làm mờ bề mặt đá.', 'do_note': 'Giữ độ bóng gương tự nhiên'},
                    {'title': 'Đặt trên kệ phẳng vững chắc', 'description': 'Tác phẩm đá nguyên khối có trọng lượng lớn, nên đặt ở vị trí chịu lực tốt.', 'do_note': 'Tránh va đập vào góc cạnh'},
                ],
                'heritage_metrics': [
                    {'value': '400+ Năm', 'label': 'Di sản điêu khắc đá Non Nước'},
                    {'value': '100% Đá khối', 'label': 'Chạm khắc & mài bóng thủ công'},
                ],
            },
        }

        def resolve_tpl_key(cat_obj):
            if not cat_obj:
                return 'pottery'
            if cat_obj.slug in detail_templates:
                return cat_obj.slug
            if cat_obj.parent_category and cat_obj.parent_category.slug in detail_templates:
                return cat_obj.parent_category.slug
            return 'pottery'

        for prod in Product.objects.select_related('village', 'category', 'category__parent_category').order_by('product_id'):
            t_key = resolve_tpl_key(prod.category)
            tpl = detail_templates[t_key]
            v_prefix = prod.village.slug.split('-')[0].upper()[:3]
            compare_price = (prod.base_price * Decimal('1.15')).quantize(Decimal('1000'))
            ProductDetail.objects.update_or_create(
                product=prod,
                defaults={
                    'heritage_code': f'LC-{v_prefix}-{prod.product_id:03d}',
                    'craft_subtitle': tpl['craft_subtitle'],
                    'compare_at_price': compare_price,
                    'gift_packaging_note': tpl['gift_packaging_note'],
                    'artisan_craft_note': tpl['artisan_craft_note'],
                    'shipping_note': tpl['shipping_note'],
                    'variant_option_label': tpl['variant_option_label'],
                    'specs_tab_label': tpl['specs_tab_label'],
                    'process_tab_label': tpl['process_tab_label'],
                    'care_tab_label': tpl['care_tab_label'],
                    'specifications': tpl['specifications'],
                    'crafting_steps': tpl['crafting_steps'],
                    'care_guides': tpl['care_guides'],
                    'heritage_metrics': tpl['heritage_metrics'],
                },
            )

        # =====================================================================
        # 6. WORKSHOPS, WORKSHOP_DETAILS & WORKSHOP_SESSIONS (Tables 12, 12b, 13)
        # =====================================================================
        self.stdout.write('6. Seeding workshops, workshop_details & upcoming workshop_sessions...')
        new_workshops_spec = [
            {
                'slug': 'det-lua-to-tam-co-truyen',
                'village': v_vp,
                'artisan': a_vp_hung,
                'category': cats['silk'],
                'workshop_name': 'Dệt lụa tơ tằm trên khung cửi cổ & Nhuộm thảo mộc Vạn Phúc',
                'description': 'Khám phá quy trình ươm tơ từ kén tằm, trực tiếp ngồi khung cửi đưa thoi dệt lụa vân và tự tay nhuộm chiếc khăn lụa thảo mộc mang về.',
                'duration_minutes': 180,
                'price_per_person': Decimal('450000.00'),
                'min_participants': 1,
                'location_address': 'Hợp tác xã Lụa cổ Vạn Phúc, Phố Lụa, Quận Hà Đông, Hà Nội',
                'cover_image_url': 'https://images.unsplash.com/photo-1617050318658-a9a3175e34cb?auto=format&fit=crop&w=900&q=80',
            },
            {
                'slug': 'dieu-khac-da-cam-thach-mini-non-nuoc',
                'village': v_nn,
                'artisan': a_nn_buu,
                'category': cats['stone'],
                'workshop_name': 'Trải nghiệm chạm khắc & mài bóng đá cẩm thạch Non Nước',
                'description': 'Làm quen với kỹ thuật chọn vân đá cẩm thạch Ngũ Hành Sơn, tự tay khắc họa tiết và mài nước đánh bóng vật phẩm lưu niệm cùng nghệ nhân.',
                'duration_minutes': 150,
                'price_per_person': Decimal('420000.00'),
                'min_participants': 1,
                'location_address': 'Xưởng Đá Nghệ Nhân Long Bửu, Hòa Hải, Ngũ Hành Sơn, Đà Nẵng',
                'cover_image_url': 'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=900&q=80',
            },
            {
                'slug': 'ky-thuat-mai-nuoc-son-ta',
                'village': v_tbh,
                'artisan': a_tbh_cuong,
                'category': cats['lacquer'],
                'workshop_name': 'Kỹ thuật cẩn vỏ trứng & mài nước sơn ta Tương Bình Hiệp',
                'description': 'Tự tay sáng tác bức tranh sơn mài mini trên vóc gỗ, cẩn vỏ trứng, khảm xà cừ và trải nghiệm công đoạn mài nước kỳ diệu của sơn mài Nam Bộ.',
                'duration_minutes': 120,
                'price_per_person': Decimal('320000.00'),
                'min_participants': 1,
                'location_address': 'Xưởng Sơn Mài Tương Bình Hiệp, Thủ Dầu Một, Bình Dương',
                'cover_image_url': 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=900&q=80',
            },
        ]
        workshops_by_slug = {w.slug: w for w in Workshop.objects.all()}
        for w_spec in new_workshops_spec:
            wk, _ = Workshop.objects.get_or_create(
                slug=w_spec['slug'],
                defaults={
                    'village': w_spec['village'],
                    'artisan': w_spec['artisan'],
                    'category': w_spec['category'],
                    'workshop_name': w_spec['workshop_name'],
                    'description': w_spec['description'],
                    'duration_minutes': w_spec['duration_minutes'],
                    'price_per_person': w_spec['price_per_person'],
                    'min_participants': w_spec['min_participants'],
                    'location_address': w_spec['location_address'],
                    'cover_image_url': w_spec['cover_image_url'],
                    'status': Workshop.WorkshopStatus.APPROVED,
                },
            )
            workshops_by_slug[wk.slug] = wk

        # Seed 1-to-1 WorkshopDetail for ALL workshops
        wk_detail_templates = {
            'pottery': {
                'experience_badge': 'TRẢI NGHIỆM THỦ CÔNG DI SẢN',
                'heritage_cert_label': 'Chứng nhận Làng nghề 700 năm',
                'gallery_tags': ['Lò nung củi truyền thống', 'Cốt đất sông Hồng'],
                'gallery_images': [
                    {'url': 'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=1000&q=80', 'caption': 'Không gian xưởng gốm Bát Tràng'},
                    {'url': 'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=800&q=80', 'caption': '1. Nhào đất & Vuốt cốt'},
                    {'url': 'https://images.unsplash.com/photo-1615486511484-92e172cc4fe0?auto=format&fit=crop&w=800&q=80', 'caption': '2. Tráng men rạn cổ'},
                ],
                'takeaway_summary': 'Nung & gửi tận nhà',
                'price_badge': 'Đã gồm đất & nung lò',
                'included_summary': 'Bao gồm đất sét phù sa, bàn xoay riêng, men tro trấu, nung lò 1.280°C và đóng gói chống sốc.',
                'process_subtitle': 'Hành trình đối thoại cùng đất và lửa qua bàn tay dìu dắt trực tiếp của nghệ nhân Bát Tràng.',
                'agenda_steps': [
                    {'step': '01', 'title': 'Làm quen & luyện đất sét', 'description': 'Khám phá tính dẻo của đất phù sa sông Hồng và kỹ thuật nhào đất loại bọt khí.', 'duration': '25 phút', 'highlighted': False},
                    {'step': '02', 'title': 'Vuốt gốm trên bàn xoay', 'description': 'Nghệ nhân cầm tay hướng dẫn lấy tâm và kéo dáng bình hoặc tách trà độc bản.', 'duration': '75 phút', 'highlighted': True},
                    {'step': '03', 'title': 'Khắc họa tiết & tráng men', 'description': 'Trang trí hoa văn thủ công và chọn dòng men tro hoặc men hỏa biến.', 'duration': '35 phút', 'highlighted': False},
                    {'step': '04', 'title': 'Nung lò & giao thành phẩm', 'description': 'Xưởng phơi mộc, nung lò 1.280°C và gửi hộp chống sốc về nhà sau 4 ngày.', 'duration': 'Sau buổi học', 'highlighted': False},
                ],
                'preparation_notes': [
                    {'icon': 'clock', 'title': 'Có mặt trước 15 phút', 'description': 'Thưởng trà sen khai vị và nhận tạp dề vải đũi tại xưởng.'},
                    {'icon': 'shirt', 'title': 'Trang phục gọn gàng', 'description': 'Khuyên cắt ngắn móng tay để cảm nhận đất sét chính xác hơn.'},
                    {'icon': 'calendar', 'title': 'Dời lịch & Hoàn hủy', 'description': 'Miễn phí hủy hoặc đổi ca trước 24 giờ kể từ giờ bắt đầu.'},
                ],
                'artisan_quote': '“Vuốt gốm không phải dùng sức mạnh đôi tay, mà là sự đồng điệu giữa nhịp thở và vòng quay của đất.”',
                'artisan_lineage': 'Nghệ nhân truyền đời làng cổ Bát Tràng',
                'artisan_specialty': 'Men rạn cổ & Gốm vuốt tay',
                'distance_note': 'Cách Hồ Hoàn Kiếm 14km',
                'participant_eligibility': 'Người lớn & Trẻ em từ 6 tuổi',
                'station_badge': '1 bàn xoay / học viên',
                'included_items': [
                    {'label': 'Đất sét dẻo & men tro tự nhiên', 'badge': 'Miễn phí'},
                    {'label': 'Nung lò 1.280°C & đóng gói chống sốc', 'badge': 'Miễn phí'},
                    {'label': 'Trà sen Bát Tràng đón tiếp', 'badge': 'Kèm theo'},
                ],
                'booking_policy_note': 'Miễn phí đổi lịch hoặc hủy vé trước 48 giờ; hỗ trợ bảo lưu lịch trong 30 ngày.',
            },
            'craft': {
                'experience_badge': 'TRẢI NGHIỆM THẢO MỘC CỐ ĐÔ',
                'heritage_cert_label': 'Chứng nhận Làng hương 300 năm',
                'gallery_tags': ['Trầm hương thảo mộc', 'Bó hương xòe hoa ngũ sắc'],
                'gallery_images': [
                    {'url': 'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=1000&q=80', 'caption': 'Sắc màu làng hương Thủy Xuân'},
                    {'url': 'https://images.unsplash.com/photo-1506806732259-39c2d0268443?auto=format&fit=crop&w=800&q=80', 'caption': '1. Phối bột trầm thảo mộc'},
                    {'url': 'https://images.unsplash.com/photo-1515377905703-c4788e51af15?auto=format&fit=crop&w=800&q=80', 'caption': '2. Se tăm hương thủ công'},
                ],
                'takeaway_summary': 'Mang hộp trầm về ngay',
                'price_badge': 'Đã gồm hộp hương mang về',
                'included_summary': 'Bao gồm bột trầm dó bầu, 8 vị thảo mộc, tăm tre ngũ sắc, trà sen Huế và hộp mang về.',
                'process_subtitle': 'Tự tay se từng nén hương mộc thơm dịu trong không gian nhà rường cổ kính xứ Huế.',
                'agenda_steps': [
                    {'step': '01', 'title': 'Nhận diện 8 vị thảo mộc cổ', 'description': 'Khám phá mùi hương trầm dó bầu, quế Trà My, đinh hương và thảo quả.', 'duration': '20 phút', 'highlighted': False},
                    {'step': '02', 'title': 'Se hương thủ công bằng tay', 'description': 'Trộn bột dẻo và lăn se từng que hương trên tăm tre mộc.', 'duration': '60 phút', 'highlighted': True},
                    {'step': '03', 'title': 'Xếp bó hương xòe hoa ngũ sắc', 'description': 'Tạo hình đóa hoa hương rực rỡ và chụp ảnh lưu niệm dưới nắng Huế.', 'duration': '40 phút', 'highlighted': False},
                    {'step': '04', 'title': 'Thưởng trà sen & đóng hộp', 'description': 'Thưởng trà sen cung đình và mang hộp trầm hương thành phẩm về ngay.', 'duration': '30 phút', 'highlighted': False},
                ],
                'preparation_notes': [
                    {'icon': 'clock', 'title': 'Có mặt trước 15 phút', 'description': 'Đón khách tại số 84 Huyền Trân Công Chúa, Thủy Xuân, TP. Huế.'},
                    {'icon': 'shirt', 'title': 'Gợi ý trang phục', 'description': 'Trang phục sáng màu hoặc áo dài rất nổi bật bên các bó hương ngũ sắc.'},
                    {'icon': 'calendar', 'title': 'Linh hoạt thời tiết', 'description': 'Miễn phí đổi khung giờ khi thời tiết mưa tại Huế.'},
                ],
                'artisan_quote': '“Mỗi nén hương mộc không chỉ để thơm, mà gửi trao sự thanh tịnh bình an của đất Cố đô.”',
                'artisan_lineage': 'Đời thứ 3 giữ nghề hương trầm Thủy Xuân',
                'artisan_specialty': 'Hương trầm & Thảo mộc cung đình',
                'distance_note': 'Cách Cầu Tràng Tiền 15 phút',
                'participant_eligibility': 'Người lớn & Trẻ em từ 5 tuổi',
                'station_badge': '1 bàn se hương / học viên',
                'included_items': [
                    {'label': 'Bột trầm dó bầu & thảo mộc tự nhiên', 'badge': 'Miễn phí'},
                    {'label': 'Hộp hương trầm & bó hoa lưu niệm', 'badge': 'Miễn phí'},
                    {'label': 'Trà sen Huế đón tiếp', 'badge': 'Kèm theo'},
                ],
                'booking_policy_note': 'Miễn phí hủy hoặc đổi lịch trước 48 giờ; bảo lưu suất học trong 30 ngày.',
            },
            'silk': {
                'experience_badge': 'TRẢI NGHIỆM DỆT LỤA NGÀN NĂM',
                'heritage_cert_label': 'Chứng nhận Làng lụa 1.000 năm',
                'gallery_tags': ['Khung cửi gỗ cổ truyền', 'Nhuộm thảo mộc tự nhiên'],
                'gallery_images': [
                    {'url': 'https://images.unsplash.com/photo-1617050318658-a9a3175e34cb?auto=format&fit=crop&w=1000&q=80', 'caption': 'Phố lụa cổ Vạn Phúc'},
                    {'url': 'https://images.unsplash.com/photo-1607344645866-009c320b5ab8?auto=format&fit=crop&w=800&q=80', 'caption': '1. Ươm tơ từ kén chín'},
                    {'url': 'https://images.unsplash.com/photo-1528459801416-a9e53bbf4e17?auto=format&fit=crop&w=800&q=80', 'caption': '2. Nhuộm sắc củ nâu – lá bàng'},
                ],
                'takeaway_summary': 'Khăn lụa tơ tằm mang về',
                'price_badge': 'Đã gồm phôi khăn tơ tằm',
                'included_summary': 'Bao gồm phôi khăn lụa tơ tằm 100%, nồi nhuộm thảo mộc củ nâu – lá bàng và hộp quà mang về.',
                'process_subtitle': 'Lắng nghe nhịp thoi rộn rã trên khung cửi cổ và nhuộm nên sắc màu tự nhiên của riêng bạn.',
                'agenda_steps': [
                    {'step': '01', 'title': 'Khám phá kén tằm & ươm tơ', 'description': 'Tự tay rút sợi tơ mềm óng từ kén tằm chín trong nồi nước ấm.', 'duration': '30 phút', 'highlighted': False},
                    {'step': '02', 'title': 'Đạp khung cửi & đưa thoi dệt', 'description': 'Trải nghiệm dệt lụa vân cổ truyền dưới sự hướng dẫn của nghệ nhân.', 'duration': '65 phút', 'highlighted': True},
                    {'step': '03', 'title': 'Buộc họa tiết & nhuộm thảo mộc', 'description': 'Nhuộm khăn lụa trong nước sắc củ nâu, lá bàng hoặc chàm tự nhiên.', 'duration': '55 phút', 'highlighted': False},
                    {'step': '04', 'title': 'Là hơi & đóng hộp mang về', 'description': 'Hoàn thiện và mang ngay chiếc khăn lụa độc bản về làm kỷ niệm.', 'duration': '30 phút', 'highlighted': False},
                ],
                'preparation_notes': [
                    {'icon': 'clock', 'title': 'Có mặt trước 15 phút', 'description': 'Thuận tiện di chuyển bằng tàu điện Cát Linh – Hà Đông.'},
                    {'icon': 'shirt', 'title': 'Đã chuẩn bị bảo hộ', 'description': 'Xưởng phát tạp dề chống thấm và găng tay nhuộm cho mỗi học viên.'},
                    {'icon': 'calendar', 'title': 'Chính sách đổi lịch', 'description': 'Miễn phí hủy hoặc đổi lịch trước 48 giờ.'},
                ],
                'artisan_quote': '“Mỗi thước lụa tơ tằm là kết tinh của đất trời và nhịp thở kiên nhẫn của người thợ dệt.”',
                'artisan_lineage': 'Nghệ nhân Hợp tác xã Lụa Vạn Phúc',
                'artisan_specialty': 'Lụa vân & Nhuộm thảo mộc',
                'distance_note': 'Cách trung tâm Hà Nội 10km',
                'participant_eligibility': 'Người lớn & Trẻ em từ 7 tuổi',
                'station_badge': '1 khung dệt / học viên',
                'included_items': [
                    {'label': 'Phôi khăn lụa tơ tằm Vạn Phúc 100%', 'badge': 'Miễn phí'},
                    {'label': 'Nguyên liệu nhuộm thảo mộc & là hơi', 'badge': 'Miễn phí'},
                    {'label': 'Hộp quà lụa & trà hoa đón tiếp', 'badge': 'Kèm theo'},
                ],
                'booking_policy_note': 'Miễn phí dời lịch hoặc hủy chỗ trước 48 giờ; nhận ngay khăn lụa sau buổi học.',
            },
            'stone': {
                'experience_badge': 'TRẢI NGHIỆM ĐIÊU KHẮC ĐÁ DI SẢN',
                'heritage_cert_label': 'Chứng nhận Làng đá 400 năm',
                'gallery_tags': ['Đá cẩm thạch Ngũ Hành Sơn', 'Mài bóng thủ công'],
                'gallery_images': [
                    {'url': 'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=1000&q=80', 'caption': 'Xưởng đá mỹ nghệ Non Nước'},
                    {'url': 'https://images.unsplash.com/photo-1518998053901-5348d3961a04?auto=format&fit=crop&w=800&q=80', 'caption': '1. Phác thảo & chạm đá'},
                    {'url': 'https://images.unsplash.com/photo-1507643179773-3e975d7ac515?auto=format&fit=crop&w=800&q=80', 'caption': '2. Mài nước đánh bóng gương'},
                ],
                'takeaway_summary': 'Mang vật phẩm đá về ngay',
                'price_badge': 'Đã gồm phôi đá cẩm thạch',
                'included_summary': 'Bao gồm phôi đá cẩm thạch Non Nước, bộ đục an toàn, kính bảo hộ, giấy nhám mài nước và hộp nhung mang về.',
                'process_subtitle': 'Cảm nhận sự kỳ diệu khi phiến đá thô ráp hóa thành vật phẩm cẩm thạch sáng bóng dưới bàn tay bạn.',
                'agenda_steps': [
                    {'step': '01', 'title': 'Phân biệt đá cẩm thạch tự nhiên', 'description': 'Nghệ nhân chia sẻ cách đọc vân đá và lịch sử 400 năm làng đá Non Nước.', 'duration': '20 phút', 'highlighted': False},
                    {'step': '02', 'title': 'Khắc họa tiết trên phôi đá mini', 'description': 'Thực hành đục chạm đường nét hoa sen hoặc chữ thư pháp an toàn 1-kèm-1.', 'duration': '65 phút', 'highlighted': True},
                    {'step': '03', 'title': 'Mài nước 5 cấp độ', 'description': 'Mài nhẵn bề mặt dưới dòng nước trong cho tới khi sắc vân đá bật sáng.', 'duration': '45 phút', 'highlighted': False},
                    {'step': '04', 'title': 'Đánh bóng & đóng hộp lưu niệm', 'description': 'Hoàn thiện độ bóng gương và mang tác phẩm cẩm thạch về ngay.', 'duration': '20 phút', 'highlighted': False},
                ],
                'preparation_notes': [
                    {'icon': 'clock', 'title': 'Có mặt trước 15 phút', 'description': 'Xưởng nằm ngay chân danh thắng Ngũ Hành Sơn, Đà Nẵng.'},
                    {'icon': 'shirt', 'title': 'An toàn tuyệt đối', 'description': 'Trang bị đầy đủ kính bảo hộ, khẩu trang chống bụi nước và găng tay chuyên dụng.'},
                    {'icon': 'calendar', 'title': 'Chính sách hoàn hủy', 'description': 'Miễn phí hủy hoặc đổi ca trước 48 giờ.'},
                ],
                'artisan_quote': '“Mỗi phiến đá cẩm thạch đều ẩn giấu một linh hồn, người thợ chỉ khẽ gõ đi lớp vỏ thừa để vẻ đẹp lộ diện.”',
                'artisan_lineage': 'Nghệ nhân điêu khắc đá Non Nước',
                'artisan_specialty': 'Điêu khắc cẩm thạch & Mài bóng',
                'distance_note': 'Cách Cầu Rồng Đà Nẵng 15 phút',
                'participant_eligibility': 'Người lớn & Trẻ em từ 10 tuổi',
                'station_badge': '1 bàn điêu khắc / học viên',
                'included_items': [
                    {'label': 'Phôi đá cẩm thạch Non Nước tự nhiên', 'badge': 'Miễn phí'},
                    {'label': 'Bộ dụng cụ, kính bảo hộ & mài nước', 'badge': 'Miễn phí'},
                    {'label': 'Nước thảo mộc & hộp nhung mang về', 'badge': 'Kèm theo'},
                ],
                'booking_policy_note': 'Miễn phí hủy hoặc dời lịch trước 48 giờ; mang tác phẩm đá cẩm thạch về ngay sau buổi học.',
            },
            'lacquer': {
                'experience_badge': 'TRẢI NGHIỆM SƠN MÀI MỸ NGHỆ',
                'heritage_cert_label': 'Chứng nhận Làng sơn mài 300 năm',
                'gallery_tags': ['Sơn ta truyền thống', 'Cẩn vỏ trứng & xà cừ'],
                'gallery_images': [
                    {'url': 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=1000&q=80', 'caption': 'Xưởng sơn mài Tương Bình Hiệp'},
                    {'url': 'https://images.unsplash.com/photo-1579783902614-a3fb3927b675?auto=format&fit=crop&w=800&q=80', 'caption': '1. Cẩn vỏ trứng & xà cừ'},
                    {'url': 'https://images.unsplash.com/photo-1513519245088-0e12902e5a38?auto=format&fit=crop&w=800&q=80', 'caption': '2. Mài nước hiển lộ sắc màu'},
                ],
                'takeaway_summary': 'Mang tranh sơn mài về ngay',
                'price_badge': 'Đã gồm vóc tranh & vật liệu',
                'included_summary': 'Bao gồm vóc gỗ thế sơn sẵn, vỏ trứng, xà cừ, lá vàng quỳ, đá mài nước và hộp đựng tranh.',
                'process_subtitle': 'Dùng nước trong mài nhẹ từng lớp sơn để ánh xà cừ và vàng quỳ bừng sáng dưới đầu ngón tay.',
                'agenda_steps': [
                    {'step': '01', 'title': 'Tham quan phòng ủ sơn truyền thống', 'description': 'Tìm hiểu 25 công đoạn làm vóc và bí quyết ủ sơn ta trong phòng ẩm.', 'duration': '20 phút', 'highlighted': False},
                    {'step': '02', 'title': 'Cẩn vỏ trứng & gắn xà cừ', 'description': 'Tạo hình hoa sen hoặc phong cảnh Nam Bộ trên tấm vóc 20×20cm.', 'duration': '50 phút', 'highlighted': True},
                    {'step': '03', 'title': 'Mài nước hiển lộ tầng màu', 'description': 'Mài nhẹ bằng giấy ráp dưới dòng nước để sắc màu ẩn hiện sâu lắng.', 'duration': '35 phút', 'highlighted': False},
                    {'step': '04', 'title': 'Đánh bóng & đóng hộp tranh', 'description': 'Đánh bóng gương bằng bột than mịn và mang tranh về trưng bày ngay.', 'duration': '15 phút', 'highlighted': False},
                ],
                'preparation_notes': [
                    {'icon': 'clock', 'title': 'Có mặt trước 15 phút', 'description': 'Cách trung tâm TP.HCM khoảng 50 phút di chuyển theo QL13.'},
                    {'icon': 'shirt', 'title': 'Sơn an toàn cho người mới', 'description': 'Cung cấp tạp dề, găng tay và sơn hoàn thiện không gây kích ứng.'},
                    {'icon': 'calendar', 'title': 'Chính sách đổi lịch', 'description': 'Miễn phí hủy hoặc đổi lịch trước 48 giờ.'},
                ],
                'artisan_quote': '“Sơn mài dạy ta chữ Nhẫn — chỉ khi mài nhẹ từng lớp dưới dòng nước, vẻ đẹp sâu lắng mới chịu hé lộ.”',
                'artisan_lineage': 'Nghệ nhân gạo cội Tương Bình Hiệp',
                'artisan_specialty': 'Sơn ta & Cẩn ốc xà cừ',
                'distance_note': 'Cách TP.HCM ~35km',
                'participant_eligibility': 'Người lớn & Trẻ em từ 8 tuổi',
                'station_badge': '1 bàn vóc sơn / học viên',
                'included_items': [
                    {'label': 'Vóc gỗ thế sơn, vỏ trứng & xà cừ', 'badge': 'Miễn phí'},
                    {'label': 'Lá vàng quỳ, đá mài & hộp đựng tranh', 'badge': 'Miễn phí'},
                    {'label': 'Trà thảo mộc Nam Bộ đón tiếp', 'badge': 'Kèm theo'},
                ],
                'booking_policy_note': 'Miễn phí dời lịch hoặc hủy chỗ trước 48 giờ; mang tranh sơn mài về ngay sau buổi học.',
            },
        }

        for wk in Workshop.objects.select_related('village', 'category', 'category__parent_category').order_by('workshop_id'):
            t_key = resolve_tpl_key(wk.category)
            wtpl = wk_detail_templates[t_key]
            v_prefix = wk.village.slug.split('-')[0].upper()[:2]
            WorkshopDetail.objects.update_or_create(
                workshop=wk,
                defaults={
                    'workshop_code': f'WS-{v_prefix}-{wk.workshop_id:02d}',
                    'experience_badge': wtpl['experience_badge'],
                    'heritage_cert_label': wtpl['heritage_cert_label'],
                    'gallery_tags': wtpl['gallery_tags'],
                    'gallery_images': wtpl['gallery_images'],
                    'takeaway_summary': wtpl['takeaway_summary'],
                    'price_badge': wtpl['price_badge'],
                    'included_summary': wtpl['included_summary'],
                    'process_subtitle': wtpl['process_subtitle'],
                    'agenda_steps': wtpl['agenda_steps'],
                    'preparation_notes': wtpl['preparation_notes'],
                    'artisan_quote': wtpl['artisan_quote'],
                    'artisan_lineage': wtpl['artisan_lineage'],
                    'artisan_specialty': wtpl['artisan_specialty'],
                    'distance_note': wtpl['distance_note'],
                    'participant_eligibility': wtpl['participant_eligibility'],
                    'station_badge': wtpl['station_badge'],
                    'included_items': wtpl['included_items'],
                    'booking_policy_note': wtpl['booking_policy_note'],
                },
            )

        # Create realistic December 2026 sessions (past completed + upcoming open)
        base_dec = now.replace(minute=0, second=0, microsecond=0)
        wk_bt1 = Workshop.objects.get(workshop_id=1)
        wk_bt3 = Workshop.objects.get(workshop_id=2)
        wk_tx = Workshop.objects.get(workshop_id=3)
        wk_vp = workshops_by_slug['det-lua-to-tam-co-truyen']
        wk_nn = workshops_by_slug['dieu-khac-da-cam-thach-mini-non-nuoc']
        wk_tbh = workshops_by_slug['ky-thuat-mai-nuoc-son-ta']

        sessions_plan = [
            # (key, workshop, day_offset, hour, cap, shift_label, focus, status)
            ('s_bt1_open_1', wk_bt1, 2, 9, 10, 'Ca Sáng', 'Vuốt mộc & Tạo dáng bàn xoay', WorkshopSession.SessionStatus.OPEN),
            ('s_bt1_open_2', wk_bt1, 5, 14, 10, 'Ca Chiều', 'Phục dựng men rạn tro trấu', WorkshopSession.SessionStatus.OPEN),
            ('s_bt3_open_1', wk_bt3, 1, 9, 12, 'Ca Sáng', 'Vuốt gốm & Tráng men hỏa biến', WorkshopSession.SessionStatus.OPEN),
            ('s_bt3_open_2', wk_bt3, 4, 14, 12, 'Ca Chiều', 'Chạm khắc hoa văn lam cổ', WorkshopSession.SessionStatus.OPEN),
            ('s_tx_open_1', wk_tx, 3, 9, 12, 'Ca Sáng', 'Phối 8 vị thảo mộc & Se hương trầm', WorkshopSession.SessionStatus.OPEN),
            ('s_tx_open_2', wk_tx, 6, 14, 12, 'Ca Chiều', 'Xòe bó hương ngũ sắc & Thưởng trà', WorkshopSession.SessionStatus.OPEN),
            ('s_vp_done', wk_vp, -5, 9, 10, 'Ca Sáng', 'Ươm tơ kén & Dệt khung cửi cổ', WorkshopSession.SessionStatus.COMPLETED),
            ('s_vp_open_1', wk_vp, 2, 9, 10, 'Ca Sáng', 'Dệt lụa vân & Nhuộm củ nâu', WorkshopSession.SessionStatus.OPEN),
            ('s_vp_open_2', wk_vp, 6, 14, 10, 'Ca Chiều', 'Buộc họa tiết & Nhuộm lá bàng', WorkshopSession.SessionStatus.OPEN),
            ('s_nn_done', wk_nn, -4, 9, 8, 'Ca Sáng', 'Chạm khắc & Mài nước đá cẩm thạch', WorkshopSession.SessionStatus.COMPLETED),
            ('s_nn_open_1', wk_nn, 3, 9, 8, 'Ca Sáng', 'Điêu khắc vật phẩm cẩm thạch mini', WorkshopSession.SessionStatus.OPEN),
            ('s_nn_open_2', wk_nn, 7, 14, 8, 'Ca Chiều', 'Mài gương & Đánh bóng đá Ngũ Hành', WorkshopSession.SessionStatus.OPEN),
            ('s_tbh_done', wk_tbh, -3, 14, 10, 'Ca Chiều', 'Cẩn vỏ trứng & Mài nước sơn ta', WorkshopSession.SessionStatus.COMPLETED),
            ('s_tbh_open_1', wk_tbh, 4, 9, 10, 'Ca Sáng', 'Sáng tác tranh sơn mài cẩn ốc', WorkshopSession.SessionStatus.OPEN),
            ('s_tbh_open_2', wk_tbh, 8, 14, 10, 'Ca Chiều', 'Kỹ thuật dát vàng quỳ & Mài nước', WorkshopSession.SessionStatus.OPEN),
        ]
        seeded_sessions = {}
        # Use fixed calendar anchor dates in Dec 2026 so repeated runs stay 100% idempotent
        anchor_day = timezone.make_aware(
            timezone.datetime(2026, 12, 10, 0, 0, 0),
            timezone.get_current_timezone(),
        )
        for s_key, wk_obj, d_off, hr, cap, s_label, s_focus, st in sessions_plan:
            st_dt = anchor_day + timedelta(days=d_off, hours=hr)
            en_dt = st_dt + timedelta(minutes=wk_obj.duration_minutes)
            s_obj, _ = WorkshopSession.objects.get_or_create(
                workshop=wk_obj,
                start_at=st_dt,
                defaults={
                    'end_at': en_dt,
                    'capacity': cap,
                    'booked_participants': 0,
                    'price_per_person': wk_obj.price_per_person,
                    'shift_label': s_label,
                    'session_focus': s_focus,
                    'status': st,
                },
            )
            seeded_sessions[s_key] = s_obj

        # =====================================================================
        # 7. WORKSHOP BOOKINGS (Table 14 — synced with session.booked_participants)
        # =====================================================================
        self.stdout.write('7. Seeding workshop_bookings & syncing booked_participants...')
        bookings_plan = [
            # (code, session_key, user, count, status, special_request)
            ('BK-202612-001', 's_vp_done', u_an, 2, WorkshopBooking.BookingStatus.CHECKED_IN, 'Mong muốn nhuộm khăn màu nâu củ nâu'),
            ('BK-202612-002', 's_nn_done', u_minh, 2, WorkshopBooking.BookingStatus.CHECKED_IN, 'Có 1 khách muốn khắc chữ thư pháp'),
            ('BK-202612-003', 's_tbh_done', u_huong, 3, WorkshopBooking.BookingStatus.CHECKED_IN, 'Nhóm 3 người muốn làm tranh hoa sen'),
            ('BK-202612-004', 's_bt1_open_1', u_bao_tourist, 2, WorkshopBooking.BookingStatus.CONFIRMED, 'Đặt 2 bàn xoay cạnh nhau'),
            ('BK-202612-005', 's_vp_open_1', u_ha, 2, WorkshopBooking.BookingStatus.CONFIRMED, 'Cần hỗ trợ tư vấn chọn màu nhuộm'),
            ('BK-202612-006', 's_nn_open_1', u_khai, 2, WorkshopBooking.BookingStatus.CANCELLED, 'Thay đổi lịch trình công tác tại Đà Nẵng'),
            ('BK-202612-007', 's_tbh_open_1', u_minh, 1, WorkshopBooking.BookingStatus.PENDING, None),
        ]
        seeded_bookings = {}
        for b_code, s_key, u_obj, cnt, b_status, req_note in bookings_plan:
            sess = seeded_sessions[s_key]
            u_price = sess.price_per_person
            tot = u_price * cnt
            bk, _ = WorkshopBooking.objects.get_or_create(
                booking_code=b_code,
                defaults={
                    'user': u_obj,
                    'session': sess,
                    'participant_count': cnt,
                    'unit_price': u_price,
                    'total_amount': tot,
                    'status': b_status,
                    'contact_name': u_obj.full_name,
                    'contact_phone': u_obj.phone or '0900000000',
                    'contact_email': u_obj.email,
                    'special_request': req_note,
                    'cancelled_at': (now - timedelta(days=1)) if b_status == WorkshopBooking.BookingStatus.CANCELLED else None,
                    'expires_at': (now + timedelta(hours=2)) if b_status == WorkshopBooking.BookingStatus.PENDING else None,
                },
            )
            seeded_bookings[b_code] = bk

        # Accurately sync booked_participants for all newly seeded sessions
        for s_obj in seeded_sessions.values():
            active_sum = sum(
                b.participant_count
                for b in s_obj.bookings.filter(
                    status__in=[
                        WorkshopBooking.BookingStatus.CONFIRMED,
                        WorkshopBooking.BookingStatus.CHECKED_IN,
                    ]
                )
            )
            if s_obj.booked_participants != active_sum:
                s_obj.booked_participants = active_sum
                s_obj.save(update_fields=['booked_participants'])

        # =====================================================================
        # 8. CARTS & CART ITEMS (Tables 16 & 17)
        # =====================================================================
        self.stdout.write('8. Seeding carts and cart_items...')
        carts_by_user = {}
        for t_user in all_tourists:
            cart_obj, _ = Cart.objects.get_or_create(user=t_user)
            carts_by_user[t_user.email] = cart_obj

        v_btr_1 = ProductVariant.objects.get(sku='BTR-POT-001')
        v_vp_silk_1 = ProductVariant.objects.get(sku='VP-SILK-001')
        v_tx_inc_1 = ProductVariant.objects.get(sku='TX-INC-001')
        v_nn_stn_1 = ProductVariant.objects.get(sku='NN-STN-001')
        v_nn_tea_1 = ProductVariant.objects.get(sku='NN-TEA-001')
        v_vp_dui_1 = ProductVariant.objects.get(sku='VP-DUI-001')
        v_tb_art_1 = ProductVariant.objects.get(sku='TB-ART-001')
        v_tx_que_1 = ProductVariant.objects.get(sku='TX-QUE-001')

        cart_items_plan = [
            (u_bao_tourist.email, v_btr_1, 1),
            (u_bao_tourist.email, v_nn_tea_1, 1),
            (u_an.email, v_vp_dui_1, 1),
            (u_an.email, v_tx_que_1, 2),
            (u_minh.email, v_tb_art_1, 1),
            (u_huong.email, v_vp_silk_1, 2),
            (u_khai.email, v_tx_inc_1, 1),
        ]
        for email, var_obj, qty in cart_items_plan:
            CartItem.objects.update_or_create(
                cart=carts_by_user[email],
                variant=var_obj,
                defaults={'quantity': qty},
            )

        # =====================================================================
        # 9. ORDERS & ORDER ITEMS (Tables 18 & 19 — strict village & math integrity)
        # =====================================================================
        self.stdout.write('9. Seeding orders and order_items...')
        orders_plan = [
            {
                'order_code': 'ORD-202612-001',
                'user': u_minh,
                'village': v_nn,
                'shipping_fee': Decimal('50000.00'),
                'shipping_method': Order.ShippingMethod.STANDARD,
                'payment_method': 'VNPAY',
                'status': Order.OrderStatus.COMPLETED,
                'payment_status': Order.PaymentStatus.PAID,
                'tracking_code': 'GHN-NN-261201',
                'shipping_note': 'Đóng kiện gỗ chống va đập cẩn thận',
                'days_ago': 8,
                'items': [(v_nn_tea_1, 1)],
            },
            {
                'order_code': 'ORD-202612-002',
                'user': u_an,
                'village': v_vp,
                'shipping_fee': Decimal('30000.00'),
                'shipping_method': Order.ShippingMethod.EXPRESS,
                'payment_method': 'MOMO',
                'status': Order.OrderStatus.COMPLETED,
                'payment_status': Order.PaymentStatus.PAID,
                'tracking_code': 'GHTK-VP-261202',
                'shipping_note': 'Kèm thiệp quà tặng sinh nhật',
                'days_ago': 6,
                'items': [(v_vp_dui_1, 1), (v_vp_silk_1, 1)],
            },
            {
                'order_code': 'ORD-202612-003',
                'user': u_huong,
                'village': v_tbh,
                'shipping_fee': Decimal('45000.00'),
                'shipping_method': Order.ShippingMethod.STANDARD,
                'payment_method': 'VNPAY',
                'status': Order.OrderStatus.SHIPPED,
                'payment_status': Order.PaymentStatus.PAID,
                'tracking_code': 'VTP-TBH-261203',
                'shipping_note': 'Giao giờ hành chính tại Quận 1',
                'days_ago': 3,
                'items': [(v_tb_art_1, 1)],
            },
            {
                'order_code': 'ORD-202612-004',
                'user': u_bao_tourist,
                'village': v_tx,
                'shipping_fee': Decimal('25000.00'),
                'shipping_method': Order.ShippingMethod.STANDARD,
                'payment_method': 'ZALOPAY',
                'status': Order.OrderStatus.CONFIRMED,
                'payment_status': Order.PaymentStatus.PAID,
                'tracking_code': None,
                'shipping_note': 'Gói chống ẩm kỹ giúp mình',
                'days_ago': 2,
                'items': [(v_tx_que_1, 3), (v_tx_inc_1, 1)],
            },
            {
                'order_code': 'ORD-202612-005',
                'user': u_khai,
                'village': v_nn,
                'shipping_fee': Decimal('60000.00'),
                'shipping_method': Order.ShippingMethod.STANDARD,
                'payment_method': 'BANK_TRANSFER',
                'status': Order.OrderStatus.CANCELLED,
                'payment_status': Order.PaymentStatus.PAID,
                'tracking_code': None,
                'shipping_note': 'Khách xin hủy để đổi sang kích thước cao 40cm',
                'days_ago': 1,
                'items': [(v_nn_stn_1, 1)],
            },
            {
                'order_code': 'ORD-202612-006',
                'user': u_ha,
                'village': v_bt_1,
                'shipping_fee': Decimal('35000.00'),
                'shipping_method': Order.ShippingMethod.EXPRESS,
                'payment_method': 'VNPAY',
                'status': Order.OrderStatus.PENDING,
                'payment_status': Order.PaymentStatus.UNPAID,
                'tracking_code': None,
                'shipping_note': 'Gọi trước 30 phút khi giao',
                'days_ago': 0,
                'items': [(v_btr_1, 1)],
            },
        ]

        seeded_orders = {}
        for o_spec in orders_plan:
            subtotal = sum(var.price * qty for var, qty in o_spec['items'])
            total = subtotal + o_spec['shipping_fee']
            placed_dt = now - timedelta(days=o_spec['days_ago'])
            order_obj, created = Order.objects.get_or_create(
                order_code=o_spec['order_code'],
                defaults={
                    'user': o_spec['user'],
                    'village': o_spec['village'],
                    'subtotal': subtotal,
                    'shipping_fee': o_spec['shipping_fee'],
                    'total_amount': total,
                    'recipient_name': o_spec['user'].full_name,
                    'recipient_phone': o_spec['user'].phone or '0900000000',
                    'shipping_address': o_spec['user'].address or 'TP. Hà Nội',
                    'shipping_note': o_spec['shipping_note'],
                    'shipping_method': o_spec['shipping_method'],
                    'payment_method': o_spec['payment_method'],
                    'status': o_spec['status'],
                    'payment_status': o_spec['payment_status'],
                    'tracking_code': o_spec['tracking_code'],
                    'placed_at': placed_dt,
                    'shipped_at': (placed_dt + timedelta(days=1)) if o_spec['status'] in (Order.OrderStatus.SHIPPED, Order.OrderStatus.COMPLETED) else None,
                    'delivered_at': (placed_dt + timedelta(days=3)) if o_spec['status'] == Order.OrderStatus.COMPLETED else None,
                    'expires_at': (now + timedelta(hours=12)) if o_spec['status'] == Order.OrderStatus.PENDING else None,
                },
            )
            if created or order_obj.items.count() == 0:
                for var, qty in o_spec['items']:
                    OrderItem.objects.create(
                        order=order_obj,
                        variant=var,
                        product_name_snapshot=var.product.product_name,
                        variant_name_snapshot=var.variant_name,
                        sku_snapshot=var.sku,
                        image_url_snapshot=var.product.cover_image_url or '',
                        unit_price=var.price,
                        quantity=qty,
                        line_total=var.price * qty,
                    )
            seeded_orders[o_spec['order_code']] = order_obj

        # =====================================================================
        # 10. PAYMENTS, REFUND_POLICIES & REFUNDS (Tables 20, 21, 22)
        # =====================================================================
        self.stdout.write('10. Seeding payments, refund_policies & refunds...')
        # Backfill missing payments for existing PAID orders & CONFIRMED/COMPLETED bookings
        backfill_order_ids = [4, 5]
        for oid in backfill_order_ids:
            ord_ex = Order.objects.filter(order_id=oid).first()
            if ord_ex and not ord_ex.payments.exists():
                Payment.objects.get_or_create(
                    payment_code=f'PAY-ORD-EX-{oid:03d}',
                    defaults={
                        'order': ord_ex,
                        'payment_method': ord_ex.payment_method or 'VNPAY',
                        'amount': ord_ex.total_amount,
                        'currency': 'VND',
                        'status': Payment.PaymentRecordStatus.SUCCESS,
                        'provider_transaction_id': f'VNP-EX-{oid:06d}',
                        'idempotency_key': f'idem-ord-ex-{oid}',
                        'paid_at': ord_ex.placed_at or now - timedelta(days=20),
                    },
                )

        for bid in [2, 5, 7]:
            bk_ex = WorkshopBooking.objects.filter(booking_id=bid).first()
            if bk_ex and not bk_ex.payments.exists():
                Payment.objects.get_or_create(
                    payment_code=f'PAY-BK-EX-{bid:03d}',
                    defaults={
                        'booking': bk_ex,
                        'payment_method': 'VNPAY',
                        'amount': bk_ex.total_amount,
                        'currency': 'VND',
                        'status': Payment.PaymentRecordStatus.SUCCESS,
                        'provider_transaction_id': f'VNP-BK-EX-{bid:06d}',
                        'idempotency_key': f'idem-bk-ex-{bid}',
                        'paid_at': bk_ex.created_at,
                    },
                )

        # Payments for newly seeded orders
        order_payment_status_map = {
            'ORD-202612-001': Payment.PaymentRecordStatus.SUCCESS,
            'ORD-202612-002': Payment.PaymentRecordStatus.SUCCESS,
            'ORD-202612-003': Payment.PaymentRecordStatus.SUCCESS,
            'ORD-202612-004': Payment.PaymentRecordStatus.SUCCESS,
            'ORD-202612-005': Payment.PaymentRecordStatus.SUCCESS,
            'ORD-202612-006': Payment.PaymentRecordStatus.PENDING,
        }
        seeded_payments = {}
        for idx_p, (o_code, p_st) in enumerate(order_payment_status_map.items(), start=1):
            o_obj = seeded_orders[o_code]
            pay_code = f'PAY-202612-ORD-{idx_p:03d}'
            pay_obj, _ = Payment.objects.get_or_create(
                payment_code=pay_code,
                defaults={
                    'order': o_obj,
                    'payment_method': o_obj.payment_method,
                    'amount': o_obj.total_amount,
                    'currency': 'VND',
                    'status': p_st,
                    'provider_transaction_id': f'TXN-ORD-2612-{idx_p:04d}' if p_st == Payment.PaymentRecordStatus.SUCCESS else None,
                    'idempotency_key': f'idem-{pay_code.lower()}',
                    'paid_at': o_obj.placed_at if p_st == Payment.PaymentRecordStatus.SUCCESS else None,
                },
            )
            seeded_payments[o_code] = pay_obj

        # Payments for newly seeded bookings
        booking_payment_map = [
            ('BK-202612-001', 'MOMO', Payment.PaymentRecordStatus.SUCCESS),
            ('BK-202612-002', 'VNPAY', Payment.PaymentRecordStatus.SUCCESS),
            ('BK-202612-003', 'VNPAY', Payment.PaymentRecordStatus.SUCCESS),
            ('BK-202612-004', 'ZALOPAY', Payment.PaymentRecordStatus.SUCCESS),
            ('BK-202612-005', 'VNPAY', Payment.PaymentRecordStatus.SUCCESS),
            ('BK-202612-006', 'VNPAY', Payment.PaymentRecordStatus.REFUNDED),
            ('BK-202612-007', 'VNPAY', Payment.PaymentRecordStatus.PENDING),
        ]
        for idx_bp, (b_code, p_method, p_st) in enumerate(booking_payment_map, start=1):
            b_obj = seeded_bookings[b_code]
            pay_code = f'PAY-202612-BK-{idx_bp:03d}'
            pay_obj, _ = Payment.objects.get_or_create(
                payment_code=pay_code,
                defaults={
                    'booking': b_obj,
                    'payment_method': p_method,
                    'amount': b_obj.total_amount,
                    'currency': 'VND',
                    'status': p_st,
                    'provider_transaction_id': f'TXN-BK-2612-{idx_bp:04d}' if p_st != Payment.PaymentRecordStatus.PENDING else None,
                    'idempotency_key': f'idem-{pay_code.lower()}',
                    'paid_at': (now - timedelta(days=5)) if p_st != Payment.PaymentRecordStatus.PENDING else None,
                },
            )
            seeded_payments[b_code] = pay_obj

        # Village-specific Refund Policies
        rp_prod_global = RefundPolicy.objects.filter(applies_to=RefundPolicy.AppliesTo.PRODUCT, village__isnull=True).first()
        rp_wk_global = RefundPolicy.objects.filter(applies_to=RefundPolicy.AppliesTo.WORKSHOP, village__isnull=True).first()

        rp_bt, _ = RefundPolicy.objects.get_or_create(
            policy_name='Chính sách bảo hiểm gốm sứ vỡ khi vận chuyển – Bát Tràng',
            village=v_bt_1,
            defaults={
                'applies_to': RefundPolicy.AppliesTo.PRODUCT,
                'hours_before_start': None,
                'refund_percentage': Decimal('100.00'),
                'fixed_fee': Decimal('0.00'),
                'description': 'Hoàn tiền 100% hoặc gửi bù sản phẩm mới nếu gốm bị nứt vỡ khi nhận hàng có video mở hộp.',
                'effective_from': now - timedelta(days=90),
                'status': 'ACTIVE',
            },
        )
        rp_nn, _ = RefundPolicy.objects.get_or_create(
            policy_name='Chính sách hủy đặt hàng điêu khắc đá trước khi đóng kiện – Non Nước',
            village=v_nn,
            defaults={
                'applies_to': RefundPolicy.AppliesTo.PRODUCT,
                'hours_before_start': 24,
                'refund_percentage': Decimal('95.00'),
                'fixed_fee': Decimal('0.00'),
                'description': 'Hoàn 95% giá trị đơn hàng nếu hủy trong 24 giờ trước khi xưởng đóng kiện gỗ xuất kho.',
                'effective_from': now - timedelta(days=60),
                'status': 'ACTIVE',
            },
        )
        rp_tx, _ = RefundPolicy.objects.get_or_create(
            policy_name='Chính sách hủy Workshop Thủy Xuân trong vòng 24h – 48h',
            village=v_tx,
            defaults={
                'applies_to': RefundPolicy.AppliesTo.WORKSHOP,
                'hours_before_start': 24,
                'refund_percentage': Decimal('80.00'),
                'fixed_fee': Decimal('20000.00'),
                'description': 'Hoàn 80% học phí (trừ phí nguyên liệu chuẩn bị) khi hủy trước giờ học 24 – 48 giờ.',
                'effective_from': now - timedelta(days=60),
                'status': 'ACTIVE',
            },
        )

        # Refunds across COMPLETED, PROCESSING, REQUESTED
        refunds_plan = [
            {
                'refund_code': 'REF-202612-001',
                'payment': seeded_payments['BK-202612-006'],
                'refund_policy': rp_wk_global,
                'requested_by': u_khai,
                'amount_requested': seeded_payments['BK-202612-006'].amount,
                'amount_approved': seeded_payments['BK-202612-006'].amount,
                'reason': 'Thay đổi lịch công tác đột xuất tại Đà Nẵng, báo hủy trước giờ học hơn 72 giờ.',
                'bank_name': 'Vietcombank',
                'bank_account_number': '0011004567890',
                'bank_account_holder': 'TRAN QUANG KHAI',
                'admin_note': 'Đủ điều kiện hoàn 100% theo chính sách hủy trước 48h. Đã chuyển khoản thành công.',
                'status': Refund.RefundStatus.COMPLETED,
                'processed_at': now - timedelta(hours=18),
                'provider_refund_id': 'VNP-REF-2612001',
            },
            {
                'refund_code': 'REF-202612-002',
                'payment': seeded_payments['ORD-202612-005'],
                'refund_policy': rp_nn,
                'requested_by': u_khai,
                'amount_requested': Decimal('3334500.00'),
                'amount_approved': Decimal('3334500.00'),
                'reason': 'Hủy đơn Tượng Quan Âm 30cm trước khi đóng kiện gỗ để đặt lại phiên bản 40cm.',
                'bank_name': 'Techcombank',
                'bank_account_number': '19034567890123',
                'bank_account_holder': 'TRAN QUANG KHAI',
                'admin_note': 'Đã xác nhận xưởng Non Nước chưa xuất kiện. Đang xử lý lệnh chuyển khoản hoàn 95%.',
                'status': Refund.RefundStatus.PROCESSING,
                'processed_at': None,
                'provider_refund_id': None,
            },
            {
                'refund_code': 'REF-202612-003',
                'payment': seeded_payments['ORD-202612-001'],
                'refund_policy': rp_prod_global,
                'requested_by': u_minh,
                'amount_requested': Decimal('150000.00'),
                'amount_approved': None,
                'reason': 'Hộp quà bên ngoài bị móp nhẹ khi giao hàng, đề nghị hỗ trợ hoàn một phần phí đóng gói.',
                'bank_name': 'MB Bank',
                'bank_account_number': '0935111222',
                'bank_account_holder': 'PHAM DUC MINH',
                'admin_note': None,
                'status': Refund.RefundStatus.REQUESTED,
                'processed_at': None,
                'provider_refund_id': None,
            },
        ]
        for rf_spec in refunds_plan:
            Refund.objects.get_or_create(
                refund_code=rf_spec['refund_code'],
                defaults={k: v for k, v in rf_spec.items() if k != 'refund_code'},
            )

        # =====================================================================
        # 11. REVIEWS (Table 15 — verified buyers & workshop participants + village replies)
        # =====================================================================
        self.stdout.write('11. Seeding verified product & workshop reviews with artisan replies...')
        prod_nn_tea = Product.objects.get(slug='bo-tra-cu-da-cam-thach-ngu-sac-non-nuoc')
        prod_vp_dui = Product.objects.get(slug='khan-choang-dui-to-tam-nhuom-cu-nau')
        prod_tx_que = Product.objects.get(slug='ong-huong-que-tu-nhien-thuy-xuan')

        reviews_plan = [
            {
                'user': u_minh,
                'product': prod_nn_tea,
                'booking': None,
                'rating': 5,
                'title': 'Bộ trà cụ đá cẩm thạch nặng tay, vân đá tự nhiên cực kỳ sang trọng',
                'content': 'Xưởng Non Nước đóng kiện gỗ cực kỳ chắc chắn. Bộ ấm chén mài bóng mịn, pha trà giữ nhiệt lâu hơn hẳn so với gốm thường.',
                'reply_content': 'Cảm ơn anh Minh đã tin tưởng tác phẩm của Làng Đá Non Nước! Chúc anh có những buổi thưởng trà thật thư thái bên gia đình.',
                'replied_by': v_nn.manager_user,
            },
            {
                'user': u_an,
                'product': prod_vp_dui,
                'booking': None,
                'rating': 5,
                'title': 'Khăn đũi tơ tằm mềm nhẹ, sắc nâu củ nâu rất tinh tế',
                'content': 'Vải đũi mộc mạc nhưng rất thoáng, không hề bị bí cổ. Mùi thơm nhẹ của thảo mộc tự nhiên và hộp quà ép kim làm quà biếu rất ưng ý.',
                'reply_content': 'Làng Lụa Vạn Phúc rất vui khi chị An hài lòng với dòng khăn nhuộm củ nâu tự nhiên của nghệ nhân Đỗ Thị Thu ạ!',
                'replied_by': v_vp.manager_user,
            },
            {
                'user': u_bao_tourist,
                'product': prod_tx_que,
                'booking': None,
                'rating': 4,
                'title': 'Hương quế thơm ấm dịu nhẹ, không bị cay mắt',
                'content': 'Đốt trong phòng làm việc rất dễ chịu, khói ít và thơm mùi quế mộc tự nhiên. Giao hàng nhanh, ống tre đóng gói đẹp.',
                'reply_content': None,
                'replied_by': None,
            },
            {
                'user': u_an,
                'product': None,
                'booking': seeded_bookings['BK-202612-001'],
                'rating': 5,
                'title': 'Trải nghiệm ngồi khung cửi dệt lụa Vạn Phúc vô cùng đáng nhớ!',
                'content': 'Nghệ nhân hướng dẫn từng nhịp đạp khung cửi rất kiên nhẫn. Cả nhà mình ai cũng có chiếc khăn nhuộm lá bàng tự tay làm mang về.',
                'reply_content': 'Cảm ơn chị An và gia đình đã ghé thăm Phố Lụa Vạn Phúc! Hẹn gặp lại gia đình vào mùa lễ hội làng nghề sắp tới.',
                'replied_by': v_vp.manager_user,
            },
            {
                'user': u_minh,
                'product': None,
                'booking': seeded_bookings['BK-202612-002'],
                'rating': 5,
                'title': 'Workshop chạm khắc đá cẩm thạch rất thú vị và an toàn',
                'content': 'Lần đầu tự tay cầm đục và mài nước phiến đá Ngũ Hành Sơn. Thành phẩm bóng loáng mang về trưng bàn làm việc ai cũng khen.',
                'reply_content': 'Cảm ơn anh Minh đã dành lời khen cho xưởng nghệ nhân Nguyễn Long Bửu!',
                'replied_by': v_nn.manager_user,
            },
            {
                'user': u_huong,
                'product': None,
                'booking': seeded_bookings['BK-202612-003'],
                'rating': 4,
                'title': 'Công đoạn mài nước sơn mài rất kỳ diệu, không gian xưởng mát mẻ',
                'content': 'Nhóm mình 3 người đều hoàn thành tranh hoa sen cẩn vỏ trứng rất ưng ý. Giá như thời lượng thêm 30 phút để tỉa kỹ hơn thì tuyệt vời nữa.',
                'reply_content': None,
                'replied_by': None,
            },
        ]
        for rev in reviews_plan:
            lookup = {'user': rev['user'], 'product': rev['product']} if rev['product'] else {'user': rev['user'], 'booking': rev['booking']}
            Review.objects.get_or_create(
                **lookup,
                defaults={
                    'product': rev['product'],
                    'booking': rev['booking'],
                    'rating': rev['rating'],
                    'title': rev['title'],
                    'content': rev['content'],
                    'status': Review.ReviewStatus.VISIBLE,
                    'reply_content': rev['reply_content'],
                    'replied_by': rev['replied_by'],
                    'replied_at': (now - timedelta(days=1)) if rev['reply_content'] else None,
                },
            )

        # =====================================================================
        # 12. CRAFT STORIES (Table 7 — strict artisan.village == story.village)
        # =====================================================================
        self.stdout.write('12. Seeding craft_stories with strict village-artisan links...')
        stories_plan = [
            {
                'slug': 'nhuom-cu-nau-la-bang-tren-lua-van-phuc',
                'village': v_vp,
                'artisan': a_vp_thu,
                'title': 'Hồi sinh sắc nhuộm củ nâu, lá bàng trên tơ lụa ngàn năm Vạn Phúc',
                'summary': 'Hành trình bền bỉ của nghệ nhân Đỗ Thị Thu đưa thuốc nhuộm thảo mộc cổ truyền trở lại khung cửi Hà Đông.',
                'content': 'Giữa nhịp sống hiện đại, nồi nước sắc củ nâu rừng và lá bàng khô tại xưởng của nghệ nhân Đỗ Thị Thu vẫn đỏ lửa đều đặn mỗi sớm mai. Để ra được sắc nâu trầm ấm không phai, mỗi tấm lụa đũi tơ tằm phải nhúng nhuộm từ 6 đến 8 lượt và hong khô hoàn toàn bằng gió tự nhiên...',
                'cover_image_url': 'https://images.unsplash.com/photo-1617050318658-a9a3175e34cb?auto=format&fit=crop&w=1200&q=80',
                'status': CraftStory.StoryStatus.APPROVED,
                'published_at': now - timedelta(days=12),
            },
            {
                'slug': 'bon-the-ky-tieng-duc-da-non-nuoc',
                'village': v_nn,
                'artisan': a_nn_buu,
                'title': 'Bốn thế kỷ tiếng đục đá ngân vang dưới chân Ngũ Hành Sơn',
                'summary': 'Từ những người thợ Thanh Hóa khai lập nghề thế kỷ XVII đến di sản điêu khắc đá cẩm thạch nức tiếng thế giới.',
                'content': 'Dưới chân năm ngọn núi Kim – Mộc – Thủy – Hỏa – Thổ, tiếng búa chạm vào phôi đá cẩm thạch tạo nên bản hòa ca suốt hơn 400 năm. Nghệ nhân Nguyễn Long Bửu kể rằng khó nhất của nghề tạc tượng không phải là sức mạnh mà là giữ được cái thần từ bi, mềm mại trên chất liệu đá cứng...',
                'cover_image_url': 'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=1200&q=80',
                'status': CraftStory.StoryStatus.APPROVED,
                'published_at': now - timedelta(days=10),
            },
            {
                'slug': 'muoi-tam-lop-son-ta-tuong-binh-hiep',
                'village': v_tbh,
                'artisan': a_tbh_tinh,
                'title': 'Mười tám lớp sơn ta & bí quyết mài nước đất Tương Bình Hiệp',
                'summary': 'Tại sao một bức tranh sơn mài truyền thống phải mất hàng tháng trời ủ ẩm và mài tay dưới dòng nước sạch?',
                'content': 'Khác với sơn công nghiệp khô nhờ nắng gió, nhựa sơn ta chỉ chín và đanh cứng khi được ủ trong buồng kín có độ ẩm trên 80%. Tại làng sơn mài Tương Bình Hiệp, nghệ nhân Trương Quan Tịnh vẫn giữ trọn quy trình 25 công đoạn từ làm vóc gỗ, cẩn vỏ trứng vịt đồng đến mài đá gan gà...',
                'cover_image_url': 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=1200&q=80',
                'status': CraftStory.StoryStatus.APPROVED,
                'published_at': now - timedelta(days=7),
            },
            {
                'slug': 'huong-que-tra-my-va-nang-vang-thuy-xuan',
                'village': v_tx,
                'artisan': a_tx_hoa,
                'title': 'Hương quế Trà My và những đóa hoa hương dưới nắng vàng Thủy Xuân',
                'summary': 'Ghi chép về công thức hương thảo mộc tiến vua không hóa chất của gia tộc nghệ nhân Lê Thị Hòa bên dòng Hương Giang.',
                'content': 'Mỗi độ nắng lên, con đường Huyền Trân Công Chúa lại rực rỡ như vườn hoa khổng lồ bởi hàng trăm bó chông hương ngũ sắc. Bên trong khoảng sân ngập hương quế, nghệ nhân Lê Thị Hòa cẩn trọng sàng lọc từng mẻ bột trầm dó bầu và vỏ quế rừng Trà My...',
                'cover_image_url': 'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=1200&q=80',
                'status': CraftStory.StoryStatus.PENDING,
                'published_at': None,
            },
        ]
        seeded_stories = {}
        for st_spec in stories_plan:
            st_obj, _ = CraftStory.objects.get_or_create(
                slug=st_spec['slug'],
                defaults={k: v for k, v in st_spec.items() if k != 'slug'},
            )
            seeded_stories[st_spec['slug']] = st_obj

        # =====================================================================
        # 13. CHATBOT: KNOWLEDGE_SOURCES, CHUNKS, SESSIONS, MESSAGES (Tables 25..28)
        # =====================================================================
        self.stdout.write('13. Seeding APPROVED knowledge_sources, knowledge_chunks, chat_sessions & chat_messages...')
        st_bt = CraftStory.objects.filter(slug='tran-tich-ngan-nam-men-gom-viet').first()
        ks_plan = [
            {
                'title': 'Hồ sơ Di sản & Trải nghiệm Làng Gốm Bát Tràng',
                'source_type': 'VILLAGE_GUIDE',
                'village': v_bt_1,
                'story': st_bt,
                'chunks': [
                    'Làng Gốm Bát Tràng (Gia Lâm, Hà Nội) có lịch sử hơn 700 năm bên tả ngạn sông Hồng, nổi tiếng với gốm vuốt tay bàn xoay, men rạn tro trấu, men ngọc thời Lý và men hỏa biến nung ở 1.280°C – 1.300°C.',
                    'Du khách có thể tham gia workshop vuốt gốm bàn xoay & phục dựng men rạn cổ (350.000đ – 380.000đ/người, 120 – 150 phút). Thành phẩm được xưởng nung lò và giao tận nhà sau 3 – 5 ngày.',
                    'Sản phẩm tiêu biểu gồm Bình gốm men ngọc Thăng Long, Bộ ấm chén men rạn cổ Phúc Lộc Thọ, Tượng Chú Tiểu Men Hoàng Thổ và Ấm trà tử sa Bát Tràng. Đóng gói chống sốc 5 lớp giao toàn quốc.',
                ],
            },
            {
                'title': 'Cẩm nang Làng Lụa Vạn Phúc – Nghệ thuật Dệt Lụa Vân & Nhuộm Thảo Mộc',
                'source_type': 'VILLAGE_GUIDE',
                'village': v_vp,
                'story': seeded_stories['nhuom-cu-nau-la-bang-tren-lua-van-phuc'],
                'chunks': [
                    'Làng Lụa Vạn Phúc (Hà Đông, Hà Nội) hơn 1.000 năm tuổi, nổi tiếng với lụa vân hoa văn chìm song hạc, ngũ phúc dệt từ 100% tơ tằm tự nhiên, mát mùa hè và ấm mùa đông.',
                    'Workshop Dệt lụa tơ tằm & Nhuộm thảo mộc có giá 450.000đ/người (180 phút), bao gồm phôi khăn lụa 100% tơ tằm để học viên tự nhuộm củ nâu, lá bàng và mang về ngay.',
                    'Cách bảo quản lụa Vạn Phúc: giặt tay nước lạnh với sữa tắm/dầu gội dịu nhẹ, không vắt xoắn mạnh, phơi bóng râm và ủi hơi nước mặt trái ở chế độ Silk (110°C).',
                ],
            },
            {
                'title': 'Cẩm nang Làng Hương Thủy Xuân – Hương Trầm Cung Đình Huế',
                'source_type': 'VILLAGE_GUIDE',
                'village': v_tx,
                'story': seeded_stories['huong-que-tra-my-va-nang-vang-thuy-xuan'],
                'chunks': [
                    'Làng Hương Thủy Xuân tọa lạc tại số 84 Huyền Trân Công Chúa, TP. Huế (cách Cầu Tràng Tiền 15 phút), nổi danh hơn 300 năm với hương trầm dó bầu và hương quế Trà My không hóa chất.',
                    'Workshop Se hương trầm hoàng cung (260.000đ/người) hướng dẫn du khách phối 8 vị thảo mộc thuốc bắc, se tăm tre ngũ sắc, xếp bó hương xòe hoa và thưởng trà sen Huế.',
                    'Các sản phẩm bán chạy tại Thủy Xuân gồm Hộp Hương Trầm Thủy Xuân Cung Đình (420.000đ) và Ống Hương Quế Trà My Sấy Nắng (180.000đ), cháy 30 – 45 phút, khói thanh nhẹ không cay mắt.',
                ],
            },
            {
                'title': 'Hồ sơ Làng Đá Mỹ Nghệ Non Nước – Ngũ Hành Sơn Đà Nẵng',
                'source_type': 'VILLAGE_GUIDE',
                'village': v_nn,
                'story': seeded_stories['bon-the-ky-tieng-duc-da-non-nuoc'],
                'chunks': [
                    'Làng Đá Non Nước (Hòa Hải, Ngũ Hành Sơn, Đà Nẵng) có lịch sử hơn 400 năm và là Di sản văn hóa phi vật thể Quốc gia, chuyên điêu khắc đá cẩm thạch nguyên khối.',
                    'Sản phẩm nổi bật trên LocalCraft gồm Tượng Quan Âm Đá Cẩm Thạch Trắng (từ 3.450.000đ) và Bộ Trà Cụ Đá Cẩm Thạch Ngũ Sắc (từ 1.850.000đ), đóng kiện gỗ bảo hiểm vận chuyển toàn quốc.',
                    'Workshop chạm khắc & mài bóng đá cẩm thạch Non Nước (420.000đ/người, 150 phút) trang bị đầy đủ kính bảo hộ, phôi đá tự nhiên và cho phép mang vật phẩm lưu niệm về ngay.',
                ],
            },
            {
                'title': 'Hồ sơ Làng Sơn Mài Tương Bình Hiệp – Thủ Dầu Một Bình Dương',
                'source_type': 'VILLAGE_GUIDE',
                'village': v_tbh,
                'story': seeded_stories['muoi-tam-lop-son-ta-tuong-binh-hiep'],
                'chunks': [
                    'Làng Sơn Mài Tương Bình Hiệp (Bình Dương, cách TP.HCM 35km) là cái nôi hơn 300 năm của nghệ thuật sơn ta Nam Bộ với quy trình 18 lớp sơn ủ buồng ẩm và mài nước thủ công.',
                    'Kỹ thuật đặc trưng gồm cẩn vỏ trứng vịt đồng, khảm xà cừ biển ngũ sắc và dát vàng quỳ trên cốt vóc gỗ xử lý chống cong vênh, bền màu hàng chục năm.',
                    'Du khách có thể tham gia workshop Cẩn vỏ trứng & mài nước sơn ta (320.000đ/người, 120 phút) và mang ngay bức tranh sơn mài mini 20×20cm về trưng bày.',
                ],
            },
        ]

        ks_objs = {}
        for ks in ks_plan:
            full_text = '\n\n'.join(ks['chunks'])
            src, _ = KnowledgeSource.objects.update_or_create(
                source_title=ks['title'],
                defaults={
                    'source_type': ks['source_type'],
                    'source_content': full_text,
                    'related_village': ks['village'],
                    'related_story': ks['story'],
                    'status': KnowledgeSource.KnowledgeStatus.APPROVED,
                    'approved_by': admin_user,
                    'approved_at': now - timedelta(days=5),
                },
            )
            ks_objs[ks['village'].slug] = src
            for c_idx, c_text in enumerate(ks['chunks']):
                c_hash = hashlib.sha256(c_text.encode('utf-8')).hexdigest()
                KnowledgeChunk.objects.update_or_create(
                    knowledge_source=src,
                    chunk_index=c_idx,
                    defaults={
                        'chunk_content': c_text,
                        'embedding_ref': f'local-rag-v1:{src.knowledge_source_id}:{c_idx}',
                        'token_count': len(c_text.split()),
                        'content_hash': c_hash,
                    },
                )

        # Realistic multi-turn Chat Sessions & Messages
        chat_plans = [
            {
                'user': u_an,
                'session_title': 'Tư vấn chọn quà khăn lụa Vạn Phúc & cách bảo quản',
                'session_key': 'seed-chat-an-van-phuc',
                'status': ChatSession.SessionStatus.ACTIVE,
                'messages': [
                    (ChatMessage.SenderType.USER, 'Mình muốn tìm khăn lụa Vạn Phúc làm quà biếu mẹ, loại nào nhuộm tự nhiên và dễ bảo quản ạ?', None),
                    (ChatMessage.SenderType.ASSISTANT, 'Chào chị An! Tại Làng Lụa Vạn Phúc hiện có Khăn Choàng Đũi Tơ Tằm Nhuộm Củ Nâu (1.150.000đ) và Khăn Lụa Vạn Phúc Họa Tiết Mây (650.000đ), dệt 100% tơ tằm và nhuộm hoàn toàn từ củ nâu, lá bàng tự nhiên, kèm hộp quà ép kim sang trọng.', {'cited_village_id': v_vp.village_id, 'cited_source_id': ks_objs['van-phuc'].knowledge_source_id}),
                    (ChatMessage.SenderType.USER, 'Giặt khăn lụa nhuộm củ nâu cần lưu ý gì để không phai màu?', None),
                    (ChatMessage.SenderType.ASSISTANT, 'Chị nên giặt tay nhẹ nhàng bằng nước lạnh với dầu gội hoặc sữa tắm dịu nhẹ, tuyệt đối không vắt xoắn mạnh, phơi trong bóng râm thoáng gió và ủi hơi nước mặt trái ở chế độ Silk (110°C) nhé!', {'cited_source_id': ks_objs['van-phuc'].knowledge_source_id}),
                ],
            },
            {
                'user': u_minh,
                'session_title': 'Hỏi về workshop điêu khắc đá Non Nước cuối tuần',
                'session_key': 'seed-chat-minh-non-nuoc',
                'status': ChatSession.SessionStatus.CLOSED,
                'messages': [
                    (ChatMessage.SenderType.USER, 'Cuối tuần này ở Đà Nẵng có workshop trải nghiệm làm đá Non Nước nào cho người mới không?', None),
                    (ChatMessage.SenderType.ASSISTANT, 'Chào anh Minh! Làng Đá Non Nước có workshop "Trải nghiệm chạm khắc & mài bóng đá cẩm thạch Non Nước" do Nghệ nhân Nguyễn Long Bửu hướng dẫn (420.000đ/người, 150 phút), rất phù hợp cho người mới và có mang tác phẩm về ngay ạ.', {'cited_village_id': v_nn.village_id, 'cited_workshop_id': wk_nn.workshop_id, 'cited_source_id': ks_objs['non-nuoc'].knowledge_source_id}),
                    (ChatMessage.SenderType.USER, 'Cảm ơn trợ lý, mình đã đặt chỗ và còn mua thêm bộ trà cụ đá cẩm thạch nữa!', None),
                    (ChatMessage.SenderType.ASSISTANT, 'Tuyệt vời ạ! Nếu cần kiểm tra tiến độ đơn hàng hoặc chính sách bảo quản đá cẩm thạch, anh cứ nhắn em bất cứ lúc nào nhé.', {'cited_village_id': v_nn.village_id}),
                ],
            },
            {
                'user': u_huong,
                'session_title': 'Khám phá sơn mài Tương Bình Hiệp gần TP.HCM',
                'session_key': 'seed-chat-huong-son-mai',
                'status': ChatSession.SessionStatus.ACTIVE,
                'messages': [
                    (ChatMessage.SenderType.USER, 'Từ Quận 1 đi làng sơn mài Tương Bình Hiệp mất bao lâu và có lớp mài sơn mài cuối tuần không?', None),
                    (ChatMessage.SenderType.ASSISTANT, 'Làng Sơn Mài Tương Bình Hiệp cách trung tâm TP.HCM khoảng 35km (~50 phút di chuyển theo QL13). Xưởng có workshop "Kỹ thuật cẩn vỏ trứng & mài nước sơn ta" giá 320.000đ/người (120 phút), mở Ca Sáng 09:00 và Ca Chiều 14:00 ạ!', {'cited_village_id': v_tbh.village_id, 'cited_workshop_id': wk_tbh.workshop_id, 'cited_source_id': ks_objs['tuong-binh-hiep'].knowledge_source_id}),
                ],
            },
        ]
        for c_plan in chat_plans:
            cs, created = ChatSession.objects.get_or_create(
                session_key=c_plan['session_key'],
                defaults={
                    'user': c_plan['user'],
                    'session_title': c_plan['session_title'],
                    'status': c_plan['status'],
                },
            )
            if created or cs.messages.count() == 0:
                for sender, content, meta in c_plan['messages']:
                    ChatMessage.objects.create(
                        chat_session=cs,
                        sender_type=sender,
                        message_content=content,
                        metadata=meta,
                    )

        # =====================================================================
        # 14. RECOMMENDATIONS: USER_PREFERENCES, FAVORITES, USER_INTERACTIONS (Tables 23, 24, 29)
        # =====================================================================
        self.stdout.write('14. Seeding user_preferences, favorites & user_interactions...')
        prefs_plan = [
            (u_an, ['silk', 'craft', 'pottery'], ['workshop', 'cultural_story', 'shopping'], ['Hà Nội', 'Thừa Thiên Huế'], Decimal('200000'), Decimal('2500000')),
            (u_khai, ['pottery', 'stone'], ['workshop', 'shopping'], ['Hà Nội', 'Đà Nẵng'], Decimal('300000'), Decimal('5000000')),
            (u_minh, ['stone', 'lacquer', 'pottery'], ['workshop', 'shopping', 'cultural_story'], ['Đà Nẵng', 'Thừa Thiên Huế', 'Bình Dương'], Decimal('250000'), Decimal('4000000')),
            (u_huong, ['lacquer', 'silk', 'craft'], ['workshop', 'shopping'], ['Bình Dương', 'Hà Nội', 'Thừa Thiên Huế'], Decimal('300000'), Decimal('3500000')),
        ]
        for u_obj, p_cats, p_acts, p_provs, min_b, max_b in prefs_plan:
            UserPreference.objects.update_or_create(
                user=u_obj,
                defaults={
                    'preferred_categories': p_cats,
                    'preferred_activities': p_acts,
                    'preferred_provinces': p_provs,
                    'min_budget': min_b,
                    'max_budget': max_b,
                    'preferred_language': 'vi',
                },
            )

        prod_tbh_art = Product.objects.get(slug='tranh-son-mai-hoa-sen-can-vo-trung')
        favorites_plan = [
            (u_bao_tourist, Favorite.TargetType.VILLAGE, v_bt_1.village_id),
            (u_bao_tourist, Favorite.TargetType.WORKSHOP, wk_bt1.workshop_id),
            (u_bao_tourist, Favorite.TargetType.PRODUCT, prod_tx_que.product_id),
            (u_an, Favorite.TargetType.VILLAGE, v_vp.village_id),
            (u_an, Favorite.TargetType.PRODUCT, prod_vp_dui.product_id),
            (u_an, Favorite.TargetType.WORKSHOP, wk_vp.workshop_id),
            (u_an, Favorite.TargetType.STORY, seeded_stories['nhuom-cu-nau-la-bang-tren-lua-van-phuc'].story_id),
            (u_minh, Favorite.TargetType.VILLAGE, v_nn.village_id),
            (u_minh, Favorite.TargetType.PRODUCT, prod_nn_tea.product_id),
            (u_minh, Favorite.TargetType.WORKSHOP, wk_nn.workshop_id),
            (u_minh, Favorite.TargetType.STORY, seeded_stories['bon-the-ky-tieng-duc-da-non-nuoc'].story_id),
            (u_huong, Favorite.TargetType.PRODUCT, prod_tbh_art.product_id),
            (u_huong, Favorite.TargetType.WORKSHOP, wk_tbh.workshop_id),
            (u_huong, Favorite.TargetType.STORY, seeded_stories['muoi-tam-lop-son-ta-tuong-binh-hiep'].story_id),
        ]
        for u_obj, t_type, t_id in favorites_plan:
            Favorite.objects.get_or_create(user=u_obj, target_type=t_type, target_id=t_id)

        interactions_plan = [
            (u_minh, UserInteraction.TargetType.VILLAGE, v_nn.village_id, UserInteraction.ActionType.SEARCH, {'query': 'đá mỹ nghệ Non Nước Đà Nẵng'}, 'seed-int-01'),
            (u_minh, UserInteraction.TargetType.PRODUCT, prod_nn_tea.product_id, UserInteraction.ActionType.VIEW, {'source': 'village_detail'}, 'seed-int-02'),
            (u_minh, UserInteraction.TargetType.PRODUCT, prod_nn_tea.product_id, UserInteraction.ActionType.ADD_TO_CART, {'variant_sku': 'NN-TEA-001'}, 'seed-int-03'),
            (u_minh, UserInteraction.TargetType.PRODUCT, prod_nn_tea.product_id, UserInteraction.ActionType.PURCHASE, {'order_code': 'ORD-202612-001'}, 'seed-int-04'),
            (u_minh, UserInteraction.TargetType.WORKSHOP, wk_nn.workshop_id, UserInteraction.ActionType.BOOKING, {'booking_code': 'BK-202612-002'}, 'seed-int-05'),
            (u_minh, UserInteraction.TargetType.STORY, seeded_stories['bon-the-ky-tieng-duc-da-non-nuoc'].story_id, UserInteraction.ActionType.VIEW, {'read_seconds': 145}, 'seed-int-06'),
            (u_an, UserInteraction.TargetType.VILLAGE, v_vp.village_id, UserInteraction.ActionType.CLICK, {'placement': 'home_featured'}, 'seed-int-07'),
            (u_an, UserInteraction.TargetType.PRODUCT, prod_vp_dui.product_id, UserInteraction.ActionType.FAVORITE, {'source': 'product_detail'}, 'seed-int-08'),
            (u_an, UserInteraction.TargetType.PRODUCT, prod_vp_dui.product_id, UserInteraction.ActionType.PURCHASE, {'order_code': 'ORD-202612-002'}, 'seed-int-09'),
            (u_an, UserInteraction.TargetType.WORKSHOP, wk_vp.workshop_id, UserInteraction.ActionType.BOOKING, {'booking_code': 'BK-202612-001'}, 'seed-int-10'),
            (u_an, UserInteraction.TargetType.STORY, seeded_stories['nhuom-cu-nau-la-bang-tren-lua-van-phuc'].story_id, UserInteraction.ActionType.FAVORITE, None, 'seed-int-11'),
            (u_huong, UserInteraction.TargetType.VILLAGE, v_tbh.village_id, UserInteraction.ActionType.VIEW, {'source': 'chatbot_recommendation'}, 'seed-int-12'),
            (u_huong, UserInteraction.TargetType.PRODUCT, prod_tbh_art.product_id, UserInteraction.ActionType.PURCHASE, {'order_code': 'ORD-202612-003'}, 'seed-int-13'),
            (u_huong, UserInteraction.TargetType.WORKSHOP, wk_tbh.workshop_id, UserInteraction.ActionType.BOOKING, {'booking_code': 'BK-202612-003'}, 'seed-int-14'),
            (u_huong, UserInteraction.TargetType.STORY, seeded_stories['muoi-tam-lop-son-ta-tuong-binh-hiep'].story_id, UserInteraction.ActionType.VIEW, {'read_seconds': 210}, 'seed-int-15'),
            (u_bao_tourist, UserInteraction.TargetType.WORKSHOP, wk_bt1.workshop_id, UserInteraction.ActionType.BOOKING, {'booking_code': 'BK-202612-004'}, 'seed-int-16'),
            (u_bao_tourist, UserInteraction.TargetType.PRODUCT, prod_tx_que.product_id, UserInteraction.ActionType.PURCHASE, {'order_code': 'ORD-202612-004'}, 'seed-int-17'),
            (u_khai, UserInteraction.TargetType.PRODUCT, Product.objects.get(slug='tuong-phat-quan-am-da-cam-thach-non-nuoc').product_id, UserInteraction.ActionType.VIEW, {'source': 'search'}, 'seed-int-18'),
        ]
        for u_obj, t_type, t_id, act_type, meta, s_key in interactions_plan:
            if not UserInteraction.objects.filter(session_key=s_key).exists():
                UserInteraction.objects.create(
                    user=u_obj,
                    target_type=t_type,
                    target_id=t_id,
                    action_type=act_type,
                    metadata=meta,
                    session_key=s_key,
                )

        # =====================================================================
        # 15. SUPPORT REQUESTS (Table 31 — previously EMPTY, now all 5 categories & 4 statuses)
        # =====================================================================
        self.stdout.write('15. Seeding support_requests across all categories & statuses...')
        mgr_bt1 = v_bt_1.manager_user
        support_plan = [
            {
                'ticket_code': 'SUP-261205-0001',
                'user': u_an,
                'category': SupportRequest.Category.EMAIL_CHANGE,
                'subject': 'Yêu cầu cập nhật email nhận hóa đơn điện tử',
                'description': 'Chào Quản trị viên, tôi muốn chuyển địa chỉ email đăng nhập sang email công việc mới để tiện lưu chứng từ đặt workshop và đơn hàng.',
                'requested_email': 'thuyan.le.work@gmail.com',
                'email_applied': False,
                'status': SupportRequest.Status.PENDING,
                'admin_note': None,
                'handled_by': None,
                'handled_at': None,
            },
            {
                'ticket_code': 'SUP-261206-0002',
                'user': u_khai,
                'category': SupportRequest.Category.PAYMENT_REFUND,
                'subject': 'Kiểm tra tiến độ hoàn tiền đơn hàng ORD-202612-005',
                'description': 'Tôi đã gửi yêu cầu hoàn tiền mã REF-202612-002 cho đơn hàng Tượng Quan Âm 30cm (ORD-202612-005) để đặt lại bản 40cm. Nhờ Admin kiểm tra giúp thời gian nhận chuyển khoản.',
                'requested_email': None,
                'email_applied': False,
                'status': SupportRequest.Status.IN_PROGRESS,
                'admin_note': 'Đã xác nhận với Làng Đá Non Nước chưa đóng kiện gỗ. Bộ phận kế toán đang thực hiện lệnh chuyển khoản hoàn 3.334.500đ.',
                'handled_by': admin_user,
                'handled_at': now - timedelta(hours=6),
            },
            {
                'ticket_code': 'SUP-261207-0003',
                'user': u_minh,
                'category': SupportRequest.Category.ORDER_WORKSHOP,
                'subject': 'Hỗ trợ xuất biên lai xác nhận tham gia workshop BK-202612-002',
                'description': 'Tôi đã hoàn thành buổi workshop chạm khắc đá cẩm thạch Non Nước (mã BK-202612-002), mong hệ thống hỗ trợ gửi biên lai xác nhận cho chuyến du lịch trải nghiệm công ty.',
                'requested_email': None,
                'email_applied': False,
                'status': SupportRequest.Status.RESOLVED,
                'admin_note': 'Đã gửi biên lai xác nhận điện tử qua email minh.pham@localcraft.vn và đồng bộ trên tài khoản du khách.',
                'handled_by': admin_user,
                'handled_at': now - timedelta(days=2),
            },
            {
                'ticket_code': 'SUP-261208-0004',
                'user': u_huong,
                'category': SupportRequest.Category.ACCOUNT,
                'subject': 'Xác minh bảo mật khi đăng nhập từ thiết bị mới',
                'description': 'Tôi vừa đổi điện thoại mới và muốn kiểm tra lịch sử đăng nhập cũng như đảm bảo các phiên cũ đã được thu hồi an toàn.',
                'requested_email': None,
                'email_applied': False,
                'status': SupportRequest.Status.RESOLVED,
                'admin_note': 'Đã kiểm tra log phiên đăng nhập và hướng dẫn người dùng đổi mật khẩu để tự động thu hồi toàn bộ refresh token cũ.',
                'handled_by': admin_user,
                'handled_at': now - timedelta(days=1),
            },
            {
                'ticket_code': 'SUP-261209-0005',
                'user': mgr_bt1,
                'category': SupportRequest.Category.OTHER,
                'subject': 'Đề xuất bổ sung chứng nhận OCOP 4 sao cho sản phẩm gốm men rạn',
                'description': 'Làng Gốm Bát Tràng vừa được cấp mới chứng nhận OCOP 4 sao cho dòng Ấm trà tử sa & Bộ ấm chén men rạn cổ. Nhờ Admin hướng dẫn cập nhật hồ sơ kiểm duyệt.',
                'requested_email': None,
                'email_applied': False,
                'status': SupportRequest.Status.IN_PROGRESS,
                'admin_note': 'Đã tiếp nhận bộ hồ sơ scan chứng nhận OCOP, đang đối chiếu thông tin trước khi cập nhật huy hiệu xác thực.',
                'handled_by': admin_user,
                'handled_at': now - timedelta(hours=12),
            },
            {
                'ticket_code': 'SUP-261204-0006',
                'user': u_ha,
                'category': SupportRequest.Category.EMAIL_CHANGE,
                'subject': 'Đổi email sang địa chỉ đã tồn tại trên hệ thống',
                'description': 'Tôi muốn đổi email sang tourist.le@localcraft.vn để dùng chung tài khoản với người thân.',
                'requested_email': 'tourist.le@localcraft.vn',
                'email_applied': False,
                'status': SupportRequest.Status.REJECTED,
                'admin_note': 'Từ chối theo chính sách bảo mật: địa chỉ email yêu cầu đã được đăng ký cho một tài khoản du khách khác trên hệ thống.',
                'handled_by': admin_user,
                'handled_at': now - timedelta(days=4),
            },
        ]
        for sr_spec in support_plan:
            SupportRequest.objects.get_or_create(
                ticket_code=sr_spec['ticket_code'],
                defaults={
                    'user': sr_spec['user'],
                    'category': sr_spec['category'],
                    'subject': sr_spec['subject'],
                    'description': sr_spec['description'],
                    'current_email_snapshot': sr_spec['user'].email,
                    'requested_email': sr_spec['requested_email'],
                    'email_applied': sr_spec['email_applied'],
                    'status': sr_spec['status'],
                    'admin_note': sr_spec['admin_note'],
                    'handled_by': sr_spec['handled_by'],
                    'handled_at': sr_spec['handled_at'],
                },
            )

        # =====================================================================
        # 16. NOTIFICATIONS (Table 30 — tightly linked to newly seeded events)
        # =====================================================================
        self.stdout.write('16. Seeding linked notifications for new orders, bookings, refunds & support...')
        notifs_plan = [
            (
                u_minh,
                'ORDER_DELIVERED',
                'Đơn hàng ORD-202612-001 đã giao thành công',
                'Bộ Trà Cụ Đá Cẩm Thạch Ngũ Sắc Non Nước đã được giao thành công. Hãy chia sẻ cảm nhận của bạn cho nghệ nhân nhé!',
                'ORDER',
                seeded_orders['ORD-202612-001'].order_id,
                True,
            ),
            (
                u_huong,
                'ORDER_SHIPPED',
                'Đơn hàng ORD-202612-003 đang trên đường giao đến bạn',
                'Làng Sơn Mài Tương Bình Hiệp đã bàn giao Tranh Sơn Mài Hoa Sen cho đơn vị vận chuyển (mã vận đơn VTP-TBH-261203).',
                'ORDER',
                seeded_orders['ORD-202612-003'].order_id,
                False,
            ),
            (
                u_bao_tourist,
                'BOOKING_CONFIRMED',
                'Đặt chỗ Workshop thành công – Mã BK-202612-004',
                'Vé trải nghiệm Kỹ thuật vuốt gốm bàn xoay & phục dựng men rạn cổ Bát Tràng (2 khách) đã được xác nhận.',
                'BOOKING',
                seeded_bookings['BK-202612-004'].booking_id,
                False,
            ),
            (
                u_bao_tourist,
                'ORDER_CONFIRMED',
                'Đơn hàng ORD-202612-004 đã được Làng Hương Thủy Xuân xác nhận',
                'Đơn hàng Ống Hương Quế Trà My & Hộp Hương Trầm Cung Đình đang được đóng gói chống ẩm chuẩn bị bàn giao vận chuyển.',
                'ORDER',
                seeded_orders['ORD-202612-004'].order_id,
                False,
            ),
            (
                u_ha,
                'WORKSHOP_REMINDER_24H',
                'Nhắc lịch: Workshop Dệt lụa Vạn Phúc sắp diễn ra!',
                'Vé BK-202612-005 tại Hợp tác xã Lụa cổ Vạn Phúc sẽ bắt đầu trong 48 giờ tới. Vui lòng có mặt trước 15 phút để đón tiếp.',
                'BOOKING',
                seeded_bookings['BK-202612-005'].booking_id,
                False,
            ),
            (
                u_khai,
                'REFUND_COMPLETED',
                'Hoàn tiền thành công yêu cầu REF-202612-001',
                'Số tiền 840.000đ cho vé workshop BK-202612-006 đã được chuyển về tài khoản Vietcombank của bạn.',
                'BOOKING',
                seeded_bookings['BK-202612-006'].booking_id,
                True,
            ),
            (
                v_vp.manager_user,
                'NEW_WORKSHOP_BOOKING',
                'Có lượt đặt workshop mới: BK-202612-005',
                'Du khách Nguyễn Hà Tourist vừa đặt 2 suất cho Ca Sáng Workshop Dệt lụa tơ tằm Vạn Phúc.',
                'BOOKING',
                seeded_bookings['BK-202612-005'].booking_id,
                False,
            ),
            (
                v_tbh.manager_user,
                'NEW_VENDOR_ORDER',
                'Đơn hàng mới ORD-202612-003 từ Nguyễn Thu Hương',
                'Khách hàng đã thanh toán 2.695.000đ cho Tranh Sơn Mài Hoa Sen Cẩn Vỏ Trứng. Vui lòng theo dõi tiến độ giao hàng.',
                'ORDER',
                seeded_orders['ORD-202612-003'].order_id,
                False,
            ),
            (
                admin_user,
                'STORY_PENDING_APPROVAL',
                'Câu chuyện làng nghề mới chờ kiểm duyệt',
                'Làng Hương Thủy Xuân vừa gửi bài viết "Hương quế Trà My và những đóa hoa hương dưới nắng vàng Thủy Xuân" chờ phê duyệt.',
                'STORY',
                seeded_stories['huong-que-tra-my-va-nang-vang-thuy-xuan'].story_id,
                False,
            ),
            (
                admin_user,
                'SUPPORT_REQUEST_NEW',
                'Yêu cầu hỗ trợ mới SUP-261205-0001 từ Lê Thúy An',
                'Người dùng Lê Thúy An gửi yêu cầu đổi địa chỉ email nhận hóa đơn điện tử, đang chờ Quản trị viên xử lý.',
                'SUPPORT_REQUEST',
                SupportRequest.objects.get(ticket_code='SUP-261205-0001').request_id,
                False,
            ),
        ]
        for n_user, n_type, n_title, n_msg, t_type, t_id, is_read in notifs_plan:
            if not n_user:
                continue
            Notification.objects.get_or_create(
                user=n_user,
                notification_type=n_type,
                title=n_title,
                target_type=t_type,
                target_id=t_id,
                defaults={
                    'message': n_msg,
                    'is_read': is_read,
                    'read_at': (now - timedelta(hours=4)) if is_read else None,
                },
            )

        self.stdout.write(self.style.SUCCESS('=== Relational sample data seeding completed successfully! ==='))

