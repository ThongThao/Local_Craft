"""
Management command to seed comprehensive, authentic sample data for ALL 31 tables in the LocalCraft database.
Usage: python manage.py seed_data --settings=config.settings.development
"""

from decimal import Decimal
from datetime import timedelta
from django.core.management.base import BaseCommand
from django.utils import timezone

# 1. Accounts
from apps.accounts.models import Role, User, UserRole
# pyrefly: ignore [missing-import]
from apps.villages.models import CraftVillage, CraftVillageDetail
# pyrefly: ignore [missing-import]
from apps.artisans.models import ArtisanProfile
# pyrefly: ignore [missing-import]
from apps.stories.models import CraftStory
# pyrefly: ignore [missing-import]
from apps.products.models import Category, Product, ProductDetail, ProductImage, ProductVariant, Inventory
# pyrefly: ignore [missing-import]
from apps.workshops.models import Workshop, WorkshopDetail, WorkshopSession
# pyrefly: ignore [missing-import]
from apps.orders.models import Order, OrderItem
# pyrefly: ignore [missing-import]
from apps.bookings.models import WorkshopBooking
# pyrefly: ignore [missing-import]
from apps.payments.models import Payment, Refund, RefundPolicy
# pyrefly: ignore [missing-import]
from apps.notifications.models import Notification
# pyrefly: ignore [missing-import]
from apps.recommendations.models import Favorite
# pyrefly: ignore [missing-import]
from apps.chatbot.models import KnowledgeSource, KnowledgeChunk


class Command(BaseCommand):
    help = 'Seed realistic sample data for all 31 tables in the LocalCraft database.'

    def handle(self, *args, **options):
        now = timezone.now()

        # =========================================================================
        # 1. ROLES (Table 2: roles)
        # =========================================================================
        self.stdout.write("1. Seeding roles...")
        roles_data = [
            ('TOURIST', 'Du khách', 'Khách du lịch trải nghiệm di sản văn hóa, mua sắm sản phẩm và đặt workshop.'),
            ('CRAFT_VILLAGE', 'Làng nghề', 'Tài khoản quản lý làng nghề thủ công truyền thống.'),
            ('ADMIN', 'Quản trị viên', 'Quản trị viên toàn quyền hệ thống LocalCraft.'),
        ]
        roles = {}
        for code, name, desc in roles_data:
            role, _ = Role.objects.get_or_create(
                role_code=code,
                defaults={'role_name': name, 'description': desc}
            )
            roles[code] = role

        # =========================================================================
        # 2. USERS & USER ROLES (Table 1: users, Table 3: user_roles)
        # =========================================================================
        self.stdout.write("2. Seeding users and user_roles...")
        # Admin
        admin_user, _ = User.objects.get_or_create(
            email='admin@localcraft.vn',
            defaults={
                'full_name': 'Quản Trị Viên LocalCraft',
                'phone': '0901234567',
                'gender': 'OTHER',
                'status': User.UserStatus.ACTIVE,
                'email_verified_at': now,
            }
        )
        admin_user.set_password('Admin@123456')
        admin_user.save()
        UserRole.objects.update_or_create(user=admin_user, defaults={'role': roles['ADMIN']})

        # Village Managers
        managers_data = [
            ('manager.bat-trang@localcraft.vn', 'Ban Quản Lý Làng Gốm Bát Tràng', '0912345671', 'Xã Bát Tràng, Gia Lâm, Hà Nội'),
            ('manager.van-phuc@localcraft.vn', 'Ban Quản Lý Làng Lụa Vạn Phúc', '0912345672', 'Phường Vạn Phúc, Hà Đông, Hà Nội'),
            ('manager.thuy-xuan@localcraft.vn', 'Ban Quản Lý Làng Hương Thủy Xuân', '0912345673', 'Đường Huyền Trân Công Chúa, TP. Huế'),
            ('manager.non-nuoc@localcraft.vn', 'Ban Quản Lý Làng Đá Non Nước', '0912345674', 'Phường Hòa Hải, Ngũ Hành Sơn, Đà Nẵng'),
            ('manager.tuong-binh-hiep@localcraft.vn', 'Ban Quản Lý Làng Sơn Mài Tương Bình Hiệp', '0912345675', 'Thủ Dầu Một, Bình Dương'),
        ]
        village_managers = {}
        for email, name, phone, addr in managers_data:
            mgr, _ = User.objects.get_or_create(
                email=email,
                defaults={
                    'full_name': name,
                    'phone': phone,
                    'address': addr,
                    'gender': 'OTHER',
                    'status': User.UserStatus.ACTIVE,
                    'email_verified_at': now,
                }
            )
            mgr.set_password('Manager@123456')
            mgr.save()
            UserRole.objects.update_or_create(user=mgr, defaults={'role': roles['CRAFT_VILLAGE']})
            village_managers[email] = mgr

        # Demo Tourist User
        tourist_user, created = User.objects.get_or_create(
            email='tourist@localcraft.vn',
            defaults={
                'full_name': 'Nguyễn Hà Tourist',
                'phone': '0987654321',
                'address': 'Số 24 phố Nhà Thờ, Phường Hàng Trống, Quận Hoàn Kiếm, TP. Hà Nội',
                'gender': 'MALE',
                'status': User.UserStatus.ACTIVE,
                'email_verified_at': timezone.now(),
            }
        )
        if created:
            tourist_user.set_password('Tourist@123456')
            tourist_user.save()
        elif not tourist_user.address:
            tourist_user.address = 'Số 24 phố Nhà Thờ, Phường Hàng Trống, Quận Hoàn Kiếm, TP. Hà Nội'
            tourist_user.save(update_fields=['address'])
        UserRole.objects.update_or_create(user=tourist_user, defaults={'role': roles['TOURIST']})

        primary_tourist = tourists[0]

        # =========================================================================
        # 3. CRAFT VILLAGES (Table 5: craft_villages)
        # =========================================================================
        self.stdout.write("3. Seeding craft_villages...")
        villages_info = [
            {
                'name': 'Làng Gốm Bát Tràng',
                'slug': 'bat-trang',
                'tagline': '“Nơi từng khối đất phù sa sông Hồng hóa thành báu vật men ngọc dưới ngọn lửa lò bầu ngàn năm.”',
                'heritage_badge': 'Hơn 700 năm gìn giữ hồn gốm Thăng Long',
                'founded_era': 'Khởi tạo thế kỷ XIV',
                'about_headline': 'Bảy thế kỷ đỏ lửa giữ hồn gốm bên tả ngạn sông Hồng',
                'province': 'Hà Nội',
                'district': 'Gia Lâm',
                'address': 'Xã Bát Tràng, Huyện Gia Lâm, Hà Nội',
                'latitude': Decimal('20.9768500'),
                'longitude': Decimal('105.9136700'),
                'description': 'Tọa lạc bên tả ngạn sông Hồng, làng cổ Bát Tràng lưu giữ hơn bảy thế kỷ kỹ nghệ vuốt tay trên bàn xoay và phối men tro trấu độc bản. Từng sản phẩm từ ấm chén tử sa đến bình men rạn đều gói trọn hơi ấm đất mẹ và bàn tay điêu luyện của nghệ nhân đất kinh kỳ.',
                'craft_specialty': 'Gốm vuốt tay, men rạn cổ & men ngọc thời Lý',
                'craft_specialty_note': 'Kỹ nghệ tạo hình bàn xoay thủ công, nung lò bầu củi 72 giờ ở 1.300°C.',
                'location_highlight': 'Làng cổ ven đê sông Hồng cách trung tâm Hồ Hoàn Kiếm chỉ 14km về phía Đông Nam.',
                'signature_feature': 'Men rạn tro trấu tự nhiên & hoa văn vẽ tay lam cổ',
                'signature_feature_note': 'Âm thanh gõ vang trong như chuông, lớp men có chiều sâu theo năm tháng.',
                'best_visit_time': '08:30 - 16:30 hàng ngày (cuối tuần mở nhiều lò gốm)',
                'opening_hours': '08:00 - 18:00',
                'travel_guide': 'Di chuyển dễ dàng bằng xe máy, ô tô hoặc xe buýt tuyến 47A từ bến Long Biên qua cầu Chương Dương dọc đê sông Hồng (~30 phút).',
                'nearby_landmarks': 'Chợ gốm cổ • Bảo tàng Gốm Bát Tràng',
                'cover_image_url': 'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=1400&q=80',
                'manager': bat_trang_manager,
            },
            {
                'name': 'Làng Hương Thủy Xuân',
                'slug': 'thuy-xuan',
                'tagline': '“Lưu giữ sắc màu và hương thơm truyền thống xứ Huế qua từng bó hương xòe hoa.”',
                'heritage_badge': 'Hơn 300 năm gìn giữ hồn trầm cố đô',
                'founded_era': 'Khởi tạo thế kỷ XVII',
                'about_headline': 'Ba thế kỷ thơm ngát thảo mộc bên dòng Hương Giang',
                'province': 'Thừa Thiên Huế',
                'district': 'TP. Huế',
                'address': 'Số 84 Huyền Trân Công Chúa, Phường Thủy Xuân, TP. Huế',
                'latitude': Decimal('16.4337400'),
                'longitude': Decimal('107.5612900'),
                'description': 'Nằm nép mình dưới chân đồi Vọng Cảnh bên dòng sông Hương thơ mộng, làng hương Thủy Xuân đã trải qua hơn 3 thế kỷ đỏ lửa giữ nghề. Từng que hương nơi đây không chỉ là vật phẩm tâm linh mà còn là kết tinh của thảo mộc tự nhiên — quế, trầm, thảo quả — được se đắp bởi đôi bàn tay tài hoa của người phụ nữ xứ Huế.',
                'craft_specialty': 'Làm hương trầm, hương quế & thảo mộc tự nhiên',
                'craft_specialty_note': 'Kỹ nghệ se bột nhang hoàn toàn bằng tay, pha chế gia truyền không phụ gia.',
                'location_highlight': 'Cung đường rực rỡ sắc màu nằm trên tuyến tham quan lăng tẩm triều Nguyễn.',
                'signature_feature': 'Bó hương xòe hoa ngũ sắc & hương mộc không hóa chất',
                'signature_feature_note': 'Mỗi bó hương tựa như một đóa hoa bung nở dưới ánh nắng vàng đất Cố đô.',
                'best_visit_time': '08:00 - 11:30 sáng (nắng đẹp phơi hương)',
                'opening_hours': '07:00 - 18:30',
                'travel_guide': 'Thuận tiện di chuyển bằng xe máy, taxi hoặc xe đạp theo đường Bùi Thị Xuân rẽ vào Huyền Trân Công Chúa (15 phút từ Cầu Tràng Tiền).',
                'nearby_landmarks': 'Tuyến đồi Vọng Cảnh • Lăng Tự Đức',
                'cover_image_url': 'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=1400&q=80',
                'manager': None,
            },
            {
                'name': 'Làng Lụa Vạn Phúc',
                'slug': 'van-phuc',
                'tagline': '“Khung cửi ngàn năm dệt nên những tấm lụa vân mềm mại, óng ả tiếng tăm kinh kỳ.”',
                'heritage_badge': 'Hơn 1.000 năm tinh hoa lụa tiến vua',
                'founded_era': 'Khởi tạo thế kỷ IX',
                'about_headline': 'Ngàn năm nhịp thoi đưa trên phố lụa cổ Hà Đông',
                'province': 'Hà Nội',
                'district': 'Hà Đông',
                'address': 'Phố Lụa, Phường Vạn Phúc, Quận Hà Đông, Hà Nội',
                'latitude': Decimal('20.9806100'),
                'longitude': Decimal('105.7745600'),
                'description': 'Làng lụa Vạn Phúc là một trong những làng dệt cổ nhất Việt Nam, nổi danh với dòng lụa vân có hoa văn chìm tinh tế, mát mẻ mùa hè và giữ ấm mùa đông. Mỗi thước lụa tơ tằm đều trải qua hàng chục công đoạn ươm tơ, mắc cửi và nhuộm thảo mộc tỉ mỉ.',
                'craft_specialty': 'Dệt lụa vân hoa chìm, gấm & đũi tơ tằm tự nhiên',
                'craft_specialty_note': 'Dệt trên khung cửi cổ truyền từ 100% kén tằm tơ tự nhiên không pha sợi tổng hợp.',
                'location_highlight': 'Con đường rợp sắc ô truyền thống nằm ngay cửa ngõ Tây Nam thủ đô Hà Nội.',
                'signature_feature': 'Lụa vân hoa văn chìm song hạc, ngũ phúc & nhuộm lá bàng',
                'signature_feature_note': 'Bề mặt lụa nhẹ như mây, ánh tơ tự nhiên và càng mặc càng mềm mượt.',
                'best_visit_time': '08:30 - 17:00 hàng ngày',
                'opening_hours': '08:00 - 19:00',
                'travel_guide': 'Cách trung tâm Hà Nội khoảng 10km theo trục Nguyễn Trãi – Quang Trung hoặc tuyến đường sắt đô thị Cát Linh – Hà Đông.',
                'nearby_landmarks': 'Phố Ô Vạn Phúc • Chùa Vạn Phúc • Đình làng cổ',
                'cover_image_url': 'https://images.unsplash.com/photo-1617050318658-a9a3175e34cb?auto=format&fit=crop&w=1400&q=80',
                'manager': None,
            },
            {
                'name': 'Làng Đá Non Nước',
                'slug': 'non-nuoc',
                'tagline': '“Tiếng đục đẽo ngân vang bên chân núi Ngũ Hành, thổi hồn vào từng phiến đá cẩm thạch.”',
                'heritage_badge': 'Hơn 400 năm điêu khắc đá di sản Quốc gia',
                'founded_era': 'Khởi tạo thế kỷ XVII',
                'about_headline': 'Bốn thế kỷ thổi sinh khí vào đá cẩm thạch Ngũ Hành Sơn',
                'province': 'Đà Nẵng',
                'district': 'Ngũ Hành Sơn',
                'address': 'Đường Huyền Trân Công Chúa, Phường Hòa Hải, Ngũ Hành Sơn, Đà Nẵng',
                'latitude': Decimal('16.0029700'),
                'longitude': Decimal('108.2634800'),
                'description': 'Ẩn mình dưới chân danh thắng Ngũ Hành Sơn, làng đá mỹ nghệ Non Nước quy tụ hàng trăm nghệ nhân bậc thầy trong nghệ thuật tạc tượng, phù điêu và vật phẩm phong thủy từ đá cẩm thạch tự nhiên.',
                'craft_specialty': 'Điêu khắc tượng nghệ thuật, phù điêu & trang sức đá cẩm thạch',
                'craft_specialty_note': 'Chạm trổ thủ công tỉ mỉ từ phôi đá nguyên khối với đường nét sống động.',
                'location_highlight': 'Nằm ngay tuyến đường ven biển kết nối trung tâm Đà Nẵng và phố cổ Hội An.',
                'signature_feature': 'Tượng đá ngũ sắc & kỹ thuật đánh bóng thủ công soi gương',
                'signature_feature_note': 'Mỗi tác phẩm là sự hòa quyện giữa vân đá thiên nhiên và tinh thần nghệ sĩ.',
                'best_visit_time': '07:30 - 17:00 hàng ngày',
                'opening_hours': '07:30 - 18:00',
                'travel_guide': 'Di chuyển khoảng 15 phút từ trung tâm Đà Nẵng theo đường Võ Nguyên Giáp – Trường Sa hướng về Hội An.',
                'nearby_landmarks': 'Danh thắng Ngũ Hành Sơn • Bãi biển Non Nước',
                'cover_image_url': 'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=1400&q=80',
                'manager': None,
            },
            {
                'name': 'Làng Chiếu Định Yên',
                'slug': 'dinh-yen',
                'tagline': '“Rực rỡ sắc lát nhuộm tự nhiên và huyền thoại chợ chiếu đêm bên dòng sông Hậu.”',
                'heritage_badge': 'Hơn 100 năm di sản văn hóa phi vật thể',
                'founded_era': 'Khởi tạo đầu thế kỷ XX',
                'about_headline': 'Sắc màu sợi lát miền Tây và ký ức chợ chiếu đêm Định Yên',
                'province': 'Đồng Tháp',
                'district': 'Lấp Vò',
                'address': 'Xã Định Yên, Huyện Lấp Vò, Tỉnh Đồng Tháp',
                'latitude': Decimal('10.2994000'),
                'longitude': Decimal('105.6197000'),
                'description': 'Làng chiếu Định Yên nức tiếng khắp vùng đồng bằng sông Cửu Long với nghề dệt chiếu bông, chiếu trắng, chiếu vảy ốc sắc nét và nét sinh hoạt văn hóa độc đáo của phiên chợ chiếu đêm xưa.',
                'craft_specialty': 'Dệt chiếu bông, chiếu lát nhuộm màu & chiếu vảy ốc truyền thống',
                'craft_specialty_note': 'Chọn sợi lát đồng đều, nhuộm màu tự nhiên và dệt chắc tay trên khung truyền thống.',
                'location_highlight': 'Nằm bên bờ sông Hậu hiền hòa, kết nối thuận tiện hành trình khám phá Sa Đéc.',
                'signature_feature': 'Họa tiết chiếu bông rực rỡ & độ bền dẻo đặc trưng miền Tây',
                'signature_feature_note': 'Mỗi lá chiếu mang hương thơm dịu mát của cỏ lát phơi nắng phương Nam.',
                'best_visit_time': '07:30 - 11:00 sáng (lúc phơi lát rực rỡ nhất)',
                'opening_hours': '07:00 - 17:30',
                'travel_guide': 'Cách TP. Sa Đéc khoảng 20 phút di chuyển theo Quốc lộ 80 về hướng huyện Lấp Vò.',
                'nearby_landmarks': 'Đình Định Yên • Làng hoa Sa Đéc',
                'cover_image_url': 'https://images.unsplash.com/photo-1509114397022-ed747cca3f65?auto=format&fit=crop&w=1400&q=80',
                'manager': None,
            },
            {
                'name': 'Làng Sơn Mài Tương Bình Hiệp',
                'slug': 'tuong-binh-hiep',
                'tagline': '“Chiều sâu 18 lớp sơn ta mài nước hòa quyện ánh xà cừ ngũ sắc đất phương Nam.”',
                'heritage_badge': 'Hơn 300 năm cái nôi sơn mài Nam Bộ',
                'founded_era': 'Khởi tạo thế kỷ XVIII',
                'about_headline': 'Ba thế kỷ kiên nhẫn mài nước làm sáng bừng sơn ta Việt',
                'province': 'Bình Dương',
                'district': 'TP. Thủ Dầu Một',
                'address': 'Phường Tương Bình Hiệp, TP. Thủ Dầu Một, Bình Dương',
                'latitude': Decimal('11.0112500'),
                'longitude': Decimal('106.6476200'),
                'description': 'Làng sơn mài Tương Bình Hiệp là chiếc nôi của nghệ thuật sơn mài mỹ nghệ miền Nam, nổi danh với kỹ thuật sơn ta truyền thống, cẩn vỏ trứng, dát vàng quỳ và khảm ốc xà cừ tinh xảo qua hơn 25 công đoạn.',
                'craft_specialty': 'Tranh sơn mài cẩn ốc, khay trà sơn ta & đồ mỹ nghệ dát vàng',
                'craft_specialty_note': 'Ủ sơn trong phòng kín ẩm và mài nước hoàn toàn bằng tay suốt nhiều tháng.',
                'location_highlight': 'Chỉ cách trung tâm TP. Hồ Chí Minh khoảng 35km, thuận tiện du lịch trải nghiệm cuối tuần.',
                'signature_feature': 'Kỹ thuật cẩn vỏ trứng & khảm xà cừ phản quang đa tầng',
                'signature_feature_note': 'Độ bóng sâu bền màu hàng chục năm, mỗi bức tranh là một độc bản.',
                'best_visit_time': '08:30 - 16:30 (Thứ 2 – Chủ nhật)',
                'opening_hours': '08:00 - 17:30',
                'travel_guide': 'Di chuyển khoảng 50 phút từ TP. Hồ Chí Minh theo Quốc lộ 13 về hướng Thủ Dầu Một rẽ vào Hồ Văn Cống.',
                'nearby_landmarks': 'Chùa Hội Khánh • Khu du lịch Đại Nam',
                'cover_image_url': 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=1400&q=80',
                'manager': None,
            },
        ]
        villages = {}
        for v in villages_info:
            village_defaults = {
                'village_name': v['name'],
                'manager_user': v['manager'],
                'description': v['description'],
                'province': v['province'],
                'district': v['district'],
                'address': v['address'],
                'latitude': v['latitude'],
                'longitude': v['longitude'],
                'cover_image_url': v['cover_image_url'],
                'status': CraftVillage.VillageStatus.ACTIVE,
            }
            detail_defaults = {
                'tagline': v['tagline'],
                'heritage_badge': v['heritage_badge'],
                'founded_era': v['founded_era'],
                'about_headline': v['about_headline'],
                'craft_specialty': v['craft_specialty'],
                'craft_specialty_note': v['craft_specialty_note'],
                'location_highlight': v['location_highlight'],
                'signature_feature': v['signature_feature'],
                'signature_feature_note': v['signature_feature_note'],
                'best_visit_time': v['best_visit_time'],
                'opening_hours': v['opening_hours'],
                'travel_guide': v['travel_guide'],
                'nearby_landmarks': v['nearby_landmarks'],
            }
            village_obj, created = CraftVillage.objects.get_or_create(
                slug=v['slug'],
                defaults=village_defaults
            )
            if not created:
                updated_fields = []
                for field_name, field_val in village_defaults.items():
                    if field_name == 'manager_user':
                        if field_val and village_obj.manager_user != field_val:
                            village_obj.manager_user = field_val
                            updated_fields.append('manager_user')
                    elif not getattr(village_obj, field_name):
                        setattr(village_obj, field_name, field_val)
                        updated_fields.append(field_name)
                if updated_fields:
                    village_obj.save(update_fields=updated_fields)

            detail_obj, detail_created = CraftVillageDetail.objects.get_or_create(
                village=village_obj,
                defaults=detail_defaults,
            )
            if not detail_created:
                detail_updated = []
                for field_name, field_val in detail_defaults.items():
                    if not getattr(detail_obj, field_name):
                        setattr(detail_obj, field_name, field_val)
                        detail_updated.append(field_name)
                if detail_updated:
                    detail_obj.save(update_fields=detail_updated)

            villages[v['slug']] = village_obj

        # Artisan Profiles (informational profiles, no user accounts)
        artisan_profile, _ = ArtisanProfile.objects.get_or_create(
            display_name='Nghệ nhân ưu tú Trần Văn Độ',
            defaults={
                'village': villages['bat-trang'],
                'avatar_url': 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=400&q=80',
                'bio': 'Người phục chế thành công các dòng men cổ Đại Việt từ thời Lý, Trần, Lê. Hơn 40 năm gắn bó với lò nung củi truyền thống Bát Tràng.',
                'experience_years': 42,
                'verification_status': ArtisanProfile.VerificationStatus.APPROVED,
            }
        )
        artisan_bt_2, _ = ArtisanProfile.objects.get_or_create(
            display_name='Nghệ nhân Tô Thanh Sơn',
            defaults={
                'village': villages['bat-trang'],
                'avatar_url': 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=400&q=80',
                'bio': 'Chuyên gia tạo hình gốm vuốt tay cỡ lớn và men tro trấu hỏa biến, trực tiếp hướng dẫn hàng nghìn du khách trải nghiệm bàn xoay.',
                'experience_years': 35,
                'verification_status': ArtisanProfile.VerificationStatus.APPROVED,
            }
        )
        artisan_van_phuc, _ = ArtisanProfile.objects.get_or_create(
            display_name='Nghệ nhân Triệu Văn Mão',
            defaults={
                'village': villages['van-phuc'],
                'avatar_url': 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=400&q=80',
                'bio': 'Hậu duệ nhiều đời giữ kỹ nghệ dệt lụa vân hoa chìm tiến vua tại phố cổ Vạn Phúc, Hà Đông.',
                'experience_years': 36,
                'verification_status': ArtisanProfile.VerificationStatus.APPROVED,
            }
        )
        artisan_vp_2, _ = ArtisanProfile.objects.get_or_create(
            display_name='Nghệ nhân Đỗ Thị Thu',
            defaults={
                'village': villages['van-phuc'],
                'avatar_url': 'https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=400&q=80',
                'bio': 'Người tiên phong kết hợp kỹ thuật nhuộm chàm, củ nâu và lá bàng tự nhiên lên lụa tơ tằm Vạn Phúc truyền thống.',
                'experience_years': 29,
                'verification_status': ArtisanProfile.VerificationStatus.APPROVED,
            }
        )
        artisan_thuy_xuan, _ = ArtisanProfile.objects.get_or_create(
            display_name='Mệ Tuyết (Tuyết Hương Trầm)',
            defaults={
                'village': villages['thuy-xuan'],
                'avatar_url': 'https://images.unsplash.com/photo-1551836022-d5d88e9218df?auto=format&fit=crop&w=400&q=80',
                'bio': 'Gương mặt quen thuộc của làng Thủy Xuân với 45 năm gắn bó với nghề, luôn nhiệt tình chỉ dạy du khách từng kỹ thuật se bột hương, nhuộm chân tre tự nhiên.',
                'experience_years': 45,
                'verification_status': ArtisanProfile.VerificationStatus.APPROVED,
            }
        )
        artisan_tx_2, _ = ArtisanProfile.objects.get_or_create(
            display_name='Nghệ nhân Lê Thị Hòa',
            defaults={
                'village': villages['thuy-xuan'],
                'avatar_url': 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=400&q=80',
                'bio': 'Truyền nhân đời thứ 3 hương trầm cung đình, chuyên phục dựng các công thức hương bài, hương quế tiến vua không khói cay mắt, giữ nguyên mùi thơm thanh tịnh.',
                'experience_years': 28,
                'verification_status': ArtisanProfile.VerificationStatus.APPROVED,
            }
        )
        artisan_non_nuoc, _ = ArtisanProfile.objects.get_or_create(
            display_name='Nghệ nhân Nguyễn Long Bửu',
            defaults={
                'village': villages['non-nuoc'],
                'avatar_url': 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=400&q=80',
                'bio': 'Hơn 32 năm chế tác tượng cẩm thạch và phù điêu nghệ thuật tại làng đá Non Nước, Ngũ Hành Sơn.',
                'experience_years': 32,
                'verification_status': ArtisanProfile.VerificationStatus.APPROVED,
            }
        )
        artisan_son_mai, _ = ArtisanProfile.objects.get_or_create(
            display_name='Nghệ nhân Trương Quan Tịnh',
            defaults={
                'village': villages['tuong-binh-hiep'],
                'avatar_url': 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=400&q=80',
                'bio': 'Nghệ nhân gạo cội gìn giữ kỹ nghệ sơn ta truyền thống, cẩn vỏ trứng và khảm xà cừ nhiều tầng tại Tương Bình Hiệp.',
                'experience_years': 38,
                'verification_status': ArtisanProfile.VerificationStatus.APPROVED,
            }
        )

        # =========================================================================
        # 5. CATEGORIES (Table 6: categories)
        # =========================================================================
        self.stdout.write("5. Seeding categories...")
        categories_data = [
            ('Gốm sứ & Men cổ', 'pottery', 'Các tác phẩm gốm đất nung, men ngọc, men rạn truyền thống.'),
            ('Lụa & Dệt thủ công', 'silk', 'Lụa tơ tằm, thổ cẩm, the lụa dệt tay.'),
            ('Sơn mài mỹ nghệ', 'lacquer', 'Tranh sơn mài, khay trà cẩn ốc, hộp quà lưu niệm.'),
            ('Mây tre & Trầm hương', 'craft', 'Hương trầm tự nhiên, mây tre đan tinh xảo.'),
        ]
        categories = {}
        for name, slug, desc in categories_data:
            cat, _ = Category.objects.update_or_create(
                slug=slug,
                defaults={'category_name': name, 'description': desc, 'status': Category.CategoryStatus.ACTIVE}
            )
            categories[slug] = cat

        # =========================================================================
        # 6. CRAFT STORIES (Table 7: craft_stories)
        # =========================================================================
        self.stdout.write("6. Seeding craft_stories...")
        stories_data = [
            (
                'bat-trang', 'tran-tich-ngan-nam-men-gom-viet',
                'Trầm tích ngàn năm men gốm Việt - Nghệ nhân ưu tú Trần Văn Độ',
                'Người phục sinh men ngọc thời Lý và ngọn lửa lò củi ngàn độ suốt bốn thập kỷ tại làng cổ Bát Tràng.',
                'Trong gian nhà cổ phảng phất mùi củi nung và hơi ẩm của đất sét ven đê sông Hồng, Nghệ nhân ưu tú Trần Văn Độ cẩn trọng nâng niu chiếc bình men tro thời Lý vừa ra lò...'
            ),
            (
                'van-phuc', 'tieng-thoi-det-lua-ngan-nam-van-phuc',
                'Tiếng thoi dệt lụa ngàn năm Vạn Phúc - Tấm the tiến vua',
                'Lịch sử nghìn năm của lụa tơ tằm sông Nhuệ, nơi những tấm the mỏng nhẹ như cánh ve từng làm say đắm khách buôn quốc tế.',
                'Làng lụa Vạn Phúc nằm nép mình bên dòng sông Nhuệ hiền hòa. Từ xa xưa, lụa Vạn Phúc đã nổi danh là cống phẩm thượng hạng cho hoàng triều...'
            ),
            (
                'thuy-xuan', 'sac-mau-huong-tram-xu-hue',
                'Sắc màu hương trầm Thủy Xuân - Ngát thơm Cố Đô',
                'Những bó chông hương rực rỡ xòe hoa dưới nắng vàng Cố Đô, lưu giữ nét đẹp tâm linh và thảo mộc tự nhiên.',
                'Đến với Thủy Xuân, du khách như lạc vào bức tranh rực rỡ của những đóa hoa hương sắc đỏ, vàng, lục, lam xòe tròn bên lề đường...'
            ),
        ]
        stories = {}
        for v_slug, s_slug, title, summary, content in stories_data:
            st, _ = CraftStory.objects.update_or_create(
                slug=s_slug,
                defaults={
                    'village': villages[v_slug],
                    'artisan': artisans[v_slug],
                    'title': title,
                    'summary': summary,
                    'content': content,
                    'cover_image_url': 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=1200&q=80',
                    'status': CraftStory.StoryStatus.APPROVED,
                    'published_at': now,
                }
            )
            stories[s_slug] = st

        # =========================================================================
        # 7. PRODUCTS, IMAGES, VARIANTS, INVENTORY (Tables 8, 9, 10, 11)
        # =========================================================================
        self.stdout.write("7. Seeding products, product_images, product_variants, and inventory...")
        products_info = [
            {
                'title': 'Bình Gốm Men Ngọc Thăng Long',
                'slug': 'binh-gom-men-ngoc-thang-long',
                'village': villages['bat-trang'],
                'artisan': artisans['bat-trang'],
                'category': categories['pottery'],
                'price': Decimal('2850000.00'),
                'image': 'https://images.unsplash.com/photo-1615486511484-92e172cc4fe0?auto=format&fit=crop&w=800&q=80',
                'desc': 'Tái hiện sắc xanh ngọc bích thời Lý với kỹ thuật nung củi liên tục 72 giờ tại nhiệt độ 1,300°C.',
                'variants': [
                    ('BT-POT-001', 'Men ngọc cổ (Cao 30cm)', Decimal('2850000.00'), 45),
                    ('BT-POT-002', 'Men rạn hoa lam (Cao 35cm)', Decimal('3200000.00'), 30),
                ]
            },
            {
                'title': 'Khăn Lụa Vạn Phúc Họa Tiết Mây',
                'slug': 'khan-lua-van-phuc-hoa-tiet-may',
                'village': villages['van-phuc'],
                'artisan': artisan_van_phuc,
                'category': categories['silk'],
                'price': Decimal('650000.00'),
                'image': 'https://images.unsplash.com/photo-1607344645866-009c320b5ab8?auto=format&fit=crop&w=800&q=80',
                'desc': 'Dệt từ 100% tơ tằm tự nhiên trên khung dệt cổ, nhuộm màu tự nhiên từ lá bàng và vỏ cây rừng.',
                'variants': [
                    ('VP-SILK-001', 'Màu cánh sen (180x60cm)', Decimal('650000.00'), 60),
                    ('VP-SILK-002', 'Màu lam ngọc (180x60cm)', Decimal('650000.00'), 50),
                ]
            },
            {
                'title': 'Khay Trà Sơn Mài Khảm Trai Tương Bình Hiệp',
                'slug': 'khay-tra-son-mai-kham-trai',
                'village': villages['tuong-binh-hiep'],
                'artisan': artisan_son_mai,
                'category': categories['lacquer'],
                'price': Decimal('1200000.00'),
                'image': 'https://images.unsplash.com/photo-1579783902614-a3fb3927b675?auto=format&fit=crop&w=800&q=80',
                'desc': 'Trải qua 18 lớp sơn ta mài nước thủ công, cẩn xà cừ biển tự nhiên phản quang ánh ngũ sắc.',
                'variants': [
                    ('TB-LACQ-001', 'Khay trà chữ nhật (40x25cm)', Decimal('1200000.00'), 25),
                ]
            },
            {
                'title': 'Hộp Hương Trầm Thủy Xuân Cung Đình',
                'slug': 'hop-huong-tram-thuy-xuan',
                'village': villages['thuy-xuan'],
                'artisan': artisan_thuy_xuan,
                'category': categories['craft'],
                'price': Decimal('480000.00'),
                'image': 'https://images.unsplash.com/photo-1506806732259-39c2d0268443?auto=format&fit=crop&w=800&q=80',
                'desc': 'Hộp gỗ chạm sen & bó hương trầm mộc xứ Huế se thủ công từ bột trầm dó bầu Quảng Nam kết hợp bài thuốc bắc Cố Đô.',
                'sku': 'TX-INC-001',
            },
            {
                'title': 'Hộp đốt hương trầm khảm bạc hoa văn truyền thống',
                'slug': 'hop-dot-huong-tram-kham-bac',
                'village': villages['thuy-xuan'],
                'artisan': artisan_thuy_xuan,
                'category': categories['craft'],
                'price': Decimal('1250000.00'),
                'image': 'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=800&q=80',
                'desc': 'Tác phẩm độc bản chế tác từ gỗ gụ khảm bạc họa tiết hoa sen cung đình, đi kèm bộ nụ trầm nguyên chất Thủy Xuân.',
                'sku': 'TX-INC-002',
            },
            {
                'title': 'Ống hương quế tự nhiên sấy nắng truyền thống',
                'slug': 'ong-huong-que-tu-nhien-thuy-xuan',
                'village': villages['thuy-xuan'],
                'artisan': artisan_tx_2,
                'category': categories['craft'],
                'price': Decimal('180000.00'),
                'image': 'https://images.unsplash.com/photo-1515377905703-c4788e51af15?auto=format&fit=crop&w=800&q=80',
                'desc': 'Hương quế rừng Trà My xay mịn, se tay trên chân tăm tre mộc không hóa chất, hong khô tự nhiên dưới nắng miền Trung.',
                'sku': 'TX-INC-003',
            },
            {
                'title': 'Bộ Ấm Chén Men Rạn Cổ Bát Tràng',
                'slug': 'bo-am-chen-men-ran-co-bat-trang',
                'village': villages['bat-trang'],
                'artisan': artisan_bt_2,
                'category': categories['pottery'],
                'price': Decimal('1450000.00'),
                'image': 'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=800&q=80',
                'desc': 'Bộ ấm trà 6 chén men rạn tro trấu vuốt tay, bọc đồng giả cổ tinh tế giúp giữ trọn hương trà sen Tây Hồ.',
                'sku': 'BT-POT-002',
            },
            {
                'title': 'Bình Hoa Gốm Men Tro Củi Độc Bản',
                'slug': 'binh-hoa-gom-men-tro-cui',
                'village': villages['bat-trang'],
                'artisan': artisan_bt_2,
                'category': categories['pottery'],
                'price': Decimal('2200000.00'),
                'image': 'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=800&q=80',
                'desc': 'Dáng bình vút thanh thoát phủ lớp men tro tự nhiên hỏa biến độc nhất vô nhị qua từng mẻ nung củi.',
                'sku': 'BT-POT-003',
            },
            {
                'title': 'Khăn Choàng Đũi Tơ Tằm Nhuộm Củ Nâu',
                'slug': 'khan-choang-dui-to-tam-nhuom-cu-nau',
                'village': villages['van-phuc'],
                'artisan': artisan_vp_2,
                'category': categories['silk'],
                'price': Decimal('1150000.00'),
                'image': 'https://images.unsplash.com/photo-1617050318658-a9a3175e34cb?auto=format&fit=crop&w=800&q=80',
                'desc': 'Sợi đũi tơ tằm se tay mộc mạc nhuộm sắc nâu trầm từ củ nâu rừng tự nhiên, thoáng nhẹ và sang trọng.',
                'sku': 'VP-SILK-002',
            },
        ]

        category_templates = {
            'pottery': {
                'craft_subtitle': 'GỐM SỨ VUỐT TAY TRUYỀN THỐNG',
                'gift_packaging_note': 'Đã bao gồm hộp quà giấy dó cao cấp & thẻ chứng nhận nguồn gốc',
                'artisan_craft_note': 'Mỗi tác phẩm sở hữu sắc độ men tro củi và mạng vân rạn hoàn toàn độc nhất vô nhị.',
                'shipping_note': 'Miễn phí giao hàng chống sốc 5 lớp toàn quốc',
                'variant_option_label': 'Dáng bình & Kích thước:',
                'specs_tab_label': 'Thông số tác phẩm',
                'process_tab_label': 'Quy trình nung củi',
                'care_tab_label': 'Gìn giữ cốt gốm',
                'gallery': [
                    'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1615486511484-92e172cc4fe0?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1610701596007-11502861dcfa?auto=format&fit=crop&w=900&q=80',
                ],
                'variants': [
                    {'suffix': 'A', 'name': 'Dáng giọt nước', 'size': 'Cao 22cm · Đk 14cm', 'delta': Decimal('0'), 'weight': 1250, 'qty': 6},
                    {'suffix': 'B', 'name': 'Dáng củ tỏi', 'size': 'Cao 26cm · Đk 16cm', 'delta': Decimal('250000'), 'weight': 1580, 'qty': 4},
                    {'suffix': 'C', 'name': 'Dáng tỳ bà', 'size': 'Cao 30cm · Đk 18cm', 'delta': Decimal('480000'), 'weight': 1950, 'qty': 3},
                ],
                'specifications': [
                    {'icon': 'material', 'label': 'CHẤT LIỆU THÂN BÌNH', 'title': 'Đất sét phù sa sông Hồng nung củi', 'detail': 'Lớp men tro cổ tự nhiên (tro vỏ đỗ, tro trấu và đá vôi nghiền mịn) tạo hiệu ứng men ngọc rạn ngả sắc lam xám.'},
                    {'icon': 'flame', 'label': 'NHIỆT ĐỘ NUNG KHỬ', 'title': '1.280°C liên tục trong 36 giờ', 'detail': 'Nung trong lò bầu củi truyền thống, sử dụng gỗ bạch đàn tạo khói khử sâu giúp xương gốm đanh chắc như ngọc thạch.'},
                    {'icon': 'ruler', 'label': 'KÍCH THƯỚC & TRỌNG LƯỢNG', 'title': 'Cao 22cm · Đường kính 14cm', 'detail': 'Trọng lượng xấp xỉ 1.250g. Dung tích cắm hoa hoặc trưng bày không gian trà đạo tối ưu trong gia đình.'},
                    {'icon': 'hand', 'label': 'PHƯƠNG THỨC TẠO TÁC', 'title': 'Vuốt tay 100% trên bàn xoay gỗ', 'detail': 'Không sử dụng khuôn đúc công nghiệp. Từng đường chỉ vuốt để lại vết ngấn lượn sóng tinh tế của nghệ nhân.'},
                    {'icon': 'origin', 'label': 'XUẤT XỨ & DI SẢN', 'title': 'Thôn Bát Tràng, Gia Lâm, Hà Nội', 'detail': 'Làng gốm hơn 700 năm tuổi, gìn giữ tinh hoa đồ sành ngự dụng của kinh thành Thăng Long xưa.'},
                    {'icon': 'care', 'label': 'HƯỚNG DẪN GÌN GIỮ CỐT GỐM', 'title': 'Lau bằng khăn lụa & Nước ấm', 'detail': 'Tránh sử dụng cọ sắt hoặc hóa chất tẩy mạnh; tưới nước trà xanh định kỳ để nuôi dưỡng mạng vân rạn bóng sâu.'},
                ],
                'crafting_steps': [
                    {'step': '01', 'title': 'Lọc lắng đất phù sa sông Hồng', 'duration': '7 ngày ủ đất', 'description': 'Đất sét trắng và phù sa được lọc qua 4 tầng bể lắng, loại bỏ tạp chất rồi nhào luyện thủ công cho tới độ dẻo mịn.'},
                    {'step': '02', 'title': 'Vuốt tay tạo dáng trên bàn xoay', 'duration': '2 – 4 giờ / tác phẩm', 'description': 'Nghệ nhân căn độ dày thành gốm hoàn toàn bằng cảm giác bàn tay, giữ lại nhịp vân lượn tự nhiên bên trong thân bình.'},
                    {'step': '03', 'title': 'Phối men tro trấu & vẽ lam cổ', 'duration': '1 – 2 ngày phơi gió', 'description': 'Phủ lớp men tro trấu hòa đá vôi theo tỷ lệ gia truyền giúp tạo mạng vân rạn li ti khi chênh lệch co ngót lúc hạ nhiệt.'},
                    {'step': '04', 'title': 'Nung khử lò bầu 1.280°C', 'duration': '36 – 72 giờ đỏ lửa', 'description': 'Canh lửa củi bạch đàn liên tục suốt đêm ngày rồi ủ nguội tự nhiên để xương gốm đanh vang như chuông.'},
                ],
                'care_guides': [
                    {'title': 'Làm sạch nhẹ nhàng bằng nước ấm', 'description': 'Chỉ dùng khăn bông mềm hoặc khăn lụa thấm nước ấm để lau bề mặt men, tuyệt đối tránh miếng chà kim loại.', 'do_note': 'Nên thực hiện định kỳ 1 – 2 tuần/lần'},
                    {'title': 'Nuôi vân men rạn bằng nước trà', 'description': 'Với dòng gốm men rạn cổ, dùng nước trà xanh ấm lau nhẹ giúp các đường rạn lên màu hổ phách cổ kính theo thời gian.', 'do_note': 'Bí quyết của người chơi gốm Bát Tràng'},
                    {'title': 'Tránh sốc nhiệt đột ngột', 'description': 'Không đổ nước sôi 100°C trực tiếp vào bình đang lạnh sâu; nên tráng qua nước ấm trước khi pha trà hoặc cắm hoa.', 'do_note': 'Giữ bền kết cấu xương gốm hàng chục năm'},
                    {'title': 'Đặt nơi bằng phẳng, tránh va chạm', 'description': 'Nên lót thêm đế gỗ hoặc tấm lót vải lanh bên dưới chân bình khi trưng bày trên mặt đá hoặc kính.', 'do_note': 'Bảo vệ phần chân mộc không tráng men'},
                ],
                'heritage_metrics': [
                    {'value': '700+ Năm', 'label': 'Lịch sử gìn giữ nghề tổ liên tục'},
                    {'value': '1.280°C', 'label': 'Nhiệt độ nung khử chuẩn mực'},
                ],
            },
            'silk': {
                'craft_subtitle': 'LỤA TƠ TẰM DỆT TAY CỔ TRUYỀN',
                'gift_packaging_note': 'Đã bao gồm hộp giấy mỹ thuật ép kim & túi rút bảo quản lụa',
                'artisan_craft_note': 'Từng thước lụa tơ tằm tự nhiên dệt trên khung cửi cổ, mang ánh tơ mềm mại và hoa văn chìm độc bản.',
                'shipping_note': 'Miễn phí vận chuyển hộp quà chống ẩm toàn quốc',
                'variant_option_label': 'Khổ khăn & Phiên bản dệt:',
                'specs_tab_label': 'Thông số tác phẩm',
                'process_tab_label': 'Quy trình dệt tơ',
                'care_tab_label': 'Bảo quản lụa tơ',
                'gallery': [
                    'https://images.unsplash.com/photo-1607344645866-009c320b5ab8?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1617050318658-a9a3175e34cb?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1528459801416-a9e53bbf4e17?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1558769132-cb1aea458c5e?auto=format&fit=crop&w=900&q=80',
                ],
                'variants': [
                    {'suffix': 'A', 'name': 'Khổ tiêu chuẩn', 'size': '180cm × 65cm', 'delta': Decimal('0'), 'weight': 140, 'qty': 14},
                    {'suffix': 'B', 'name': 'Khổ choàng đại', 'size': '200cm × 90cm', 'delta': Decimal('220000'), 'weight': 195, 'qty': 8},
                    {'suffix': 'C', 'name': 'Bản dệt hoa chìm VIP', 'size': '195cm × 85cm', 'delta': Decimal('390000'), 'weight': 210, 'qty': 5},
                ],
                'specifications': [
                    {'icon': 'material', 'label': 'CHẤT LIỆU SỢI TƠ', 'title': '100% Tơ tằm tự nhiên không pha', 'detail': 'Sợi tơ rút trực tiếp từ kén tằm chín vàng, giàu protein sericin tự nhiên giúp mềm mịn, mát mùa hè và ấm mùa đông.'},
                    {'icon': 'flame', 'label': 'KỸ THUẬT NHUỘM MÀU', 'title': 'Nhuộm thảo mộc & củ nâu rừng', 'detail': 'Lên màu hoàn toàn từ lá bàng, củ nâu, vỏ cây cánh kiến giúp sắc vải trầm sang, bền màu và an toàn tuyệt đối cho làn da.'},
                    {'icon': 'ruler', 'label': 'KHỔ KHĂN & TRỌNG LƯỢNG', 'title': '180cm × 65cm · Nhẹ chỉ 140g', 'detail': 'Độ rủ tự nhiên, biên khăn viền thủ công tinh xảo phù hợp quàng cổ, khoác vai hoặc làm quà tặng ngoại giao.'},
                    {'icon': 'hand', 'label': 'KHUNG CỬI DỆT TAY', 'title': 'Dệt hoa văn chìm trên khung gỗ', 'detail': 'Mỗi ngày một nghệ nhân lành nghề chỉ dệt được từ 2 – 3 mét lụa vân hoa chìm sắc nét.'},
                    {'icon': 'origin', 'label': 'XUẤT XỨ & DI SẢN', 'title': 'Phường Vạn Phúc, Hà Đông, Hà Nội', 'detail': 'Làng lụa cổ hơn 1.000 năm tuổi, từng là nơi cung tiến lụa vân cho triều đình phong kiến Việt Nam.'},
                    {'icon': 'care', 'label': 'HƯỚNG DẪN BẢO QUẢN LỤA', 'title': 'Giặt tay nước lạnh & Phơi râm', 'detail': 'Sử dụng sữa tắm hoặc dầu gội dịu nhẹ, không vắt xoắn mạnh và ủi mặt trái bằng bàn là hơi nước ở nhiệt độ thấp.'},
                ],
                'crafting_steps': [
                    {'step': '01', 'title': 'Tuyển chọn kén tằm tơ loại 1', 'duration': '2 ngày phân loại', 'description': 'Kén tằm được chọn lọc thủ công theo độ dày sợi và màu sắc đồng đều trước khi đưa vào nồi ươm nước ấm.'},
                    {'step': '02', 'title': 'Ươm tơ & se sợi mộc', 'duration': '3 ngày chuẩn bị sợi', 'description': 'Rút tơ mượt mà, đánh suốt và mắc sợi dọc lên trục khung cửi đòi hỏi sự kiên nhẫn và độ căng sợi chuẩn xác.'},
                    {'step': '03', 'title': 'Dệt hoa văn chìm song hạc / mây cổ', 'duration': '1 – 2 ngày / khăn', 'description': 'Nhịp thoi đưa đều tay tạo nên những đường vân nổi chìm chỉ ánh lên rõ nét dưới góc sáng tự nhiên.'},
                    {'step': '04', 'title': 'Nhuộm thảo mộc & hoàn thiện biên', 'duration': '4 – 6 lượt nhuộm phơi', 'description': 'Nhúng nhuộm nhiều lần trong nước sắc củ nâu, lá bàng rồi phơi gió tự nhiên và se tua rua hoàn thiện bằng tay.'},
                ],
                'care_guides': [
                    {'title': 'Giặt tay dịu nhẹ với nước lạnh', 'description': 'Hòa loãng dầu gội hoặc nước giặt chuyên dụng cho lụa, bóp nhẹ trong 2 – 3 phút rồi xả sạch bằng nước mát.', 'do_note': 'Không dùng bột giặt có chất tẩy mạnh'},
                    {'title': 'Thấm nước bằng khăn bông sạch', 'description': 'Trải khăn lụa lên khăn bông khô và cuộn nhẹ để thấm nước, tuyệt đối không vắt xoắn làm gãy sợi tơ.', 'do_note': 'Giữ nguyên độ rủ và bề mặt óng mượt'},
                    {'title': 'Phơi nơi thoáng gió, tránh nắng gắt', 'description': 'Tia UV trực tiếp dễ làm phai sắc nhuộm thảo mộc tự nhiên và làm khô xơ sợi tơ tằm.', 'do_note': 'Phơi bóng râm giúp lụa bền màu nhiều năm'},
                    {'title': 'Ủi hơi nước nhiệt thấp mặt trái', 'description': 'Nên ủi khi lụa còn hơi ẩm nhẹ ở chế độ Silk (110°C) và bảo quản trong túi vải thoáng khí.', 'do_note': 'Tránh xịt nước hoa trực tiếp lên bề mặt lụa'},
                ],
                'heritage_metrics': [
                    {'value': '1.000+ Năm', 'label': 'Tinh hoa dệt lụa tiến vua Vạn Phúc'},
                    {'value': '100% Tơ tằm', 'label': 'Sợi tự nhiên dệt tay không pha trộn'},
                ],
            },
            'lacquer': {
                'craft_subtitle': 'SƠN MÀI CẨN ỐC NAM BỘ',
                'gift_packaging_note': 'Đã bao gồm hộp gỗ bọc nhung sang trọng & chứng thư nghệ nhân',
                'artisan_craft_note': 'Trải qua 18 lớp sơn ta ủ ẩm và mài nước hoàn toàn bằng tay, tạo độ bóng sâu bền vững hàng chục năm.',
                'shipping_note': 'Miễn phí đóng kiện chống va đập & bảo hiểm vận chuyển',
                'variant_option_label': 'Kích thước & Phiên bản khảm:',
                'specs_tab_label': 'Thông số tác phẩm',
                'process_tab_label': 'Quy trình mài nước',
                'care_tab_label': 'Gìn giữ sơn mài',
                'gallery': [
                    'https://images.unsplash.com/photo-1579783902614-a3fb3927b675?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1513519245088-0e12902e5a38?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1578301978693-85fa9c0320b9?auto=format&fit=crop&w=900&q=80',
                ],
                'variants': [
                    {'suffix': 'A', 'name': 'Khay chữ nhật cổ điển', 'size': '36cm × 24cm', 'delta': Decimal('0'), 'weight': 980, 'qty': 5},
                    {'suffix': 'B', 'name': 'Khay tròn cẩn ốc ngũ sắc', 'size': 'Đk 32cm · Cao 3.5cm', 'delta': Decimal('180000'), 'weight': 890, 'qty': 4},
                    {'suffix': 'C', 'name': 'Bộ khay + Hộp trà đồng bộ', 'size': '42cm × 28cm', 'delta': Decimal('650000'), 'weight': 1650, 'qty': 2},
                ],
                'specifications': [
                    {'icon': 'material', 'label': 'CỐT VÓC & SƠN TA', 'title': 'Gỗ lõi tự nhiên & Nhựa sơn Phú Thọ', 'detail': 'Cốt gỗ xử lý chống cong vênh, bó vải màn và hom đất phù sa hòa nhựa sơn ta nguyên chất.'},
                    {'icon': 'flame', 'label': 'SỐ LỚP Ủ & MÀI NƯỚC', 'title': '18 lớp sơn ủ ẩm suốt 45 ngày', 'detail': 'Mỗi lớp sơn phải ủ trong phòng kín độ ẩm 80% để chín tự nhiên rồi mới mài phẳng bằng nước sạch.'},
                    {'icon': 'ruler', 'label': 'KÍCH THƯỚC & TRỌNG LƯỢNG', 'title': '36cm × 24cm · Nặng 980g', 'detail': 'Tỷ lệ cân đối đặt vừa bộ ấm chén 6 người, bề mặt phẳng mịn phản chiếu ánh sáng sâu sang trọng.'},
                    {'icon': 'hand', 'label': 'KỸ THUẬT CẨN XÀ CỪ', 'title': 'Khảm trai biển & Vỏ trứng vịt đồng', 'detail': 'Từng mảnh ốc xà cừ được cắt cưa thủ công rồi gắn chìm dưới lớp sơn cánh gián trong suốt.'},
                    {'icon': 'origin', 'label': 'XUẤT XỨ & DI SẢN', 'title': 'Tương Bình Hiệp, Thủ Dầu Một, Bình Dương', 'detail': 'Cái nôi hơn 300 năm của nghệ thuật sơn mài mỹ nghệ miền Nam Việt Nam.'},
                    {'icon': 'care', 'label': 'BẢO QUẢN SƠN MÀI', 'title': 'Lau khăn ẩm mềm & Tránh nắng gắt', 'detail': 'Tránh ngâm nước nóng lâu hoặc dùng vật sắc nhọn kéo lê trên bề mặt sơn bóng.'},
                ],
                'crafting_steps': [
                    {'step': '01', 'title': 'Làm vóc gỗ & bó vải hom đất', 'duration': '10 ngày xử lý cốt', 'description': 'Gỗ nguyên tấm được bào phẳng, bọc vải màn và trét nhiều lớp đất phù sa trộn sơn sống để cốt vóc bền chắc tuyệt đối.'},
                    {'step': '02', 'title': 'Cẩn vỏ trứng & khảm ốc xà cừ', 'duration': '5 – 7 ngày tỉ mỉ', 'description': 'Nghệ nhân tạo hình họa tiết hoa văn truyền thống từ mảnh vỏ trai biển ngũ sắc và vỏ trứng rạn tự nhiên.'},
                    {'step': '03', 'title': 'Thế 18 lớp sơn & ủ buồng ẩm', 'duration': '25 ngày ủ sơn', 'description': 'Sơn ta chỉ khô nhờ độ ẩm, từng lớp sơn đen và cánh gián được phủ mỏng rồi ủ kín cho bề mặt đanh cứng.'},
                    {'step': '04', 'title': 'Mài nước đá gan gà & đánh bóng', 'duration': '5 ngày hoàn thiện', 'description': 'Mài nhẹ tay dưới dòng nước để các tầng màu và ánh xà cừ hiện ra lung linh rồi đánh bóng bằng bột than mịn.'},
                ],
                'care_guides': [
                    {'title': 'Lau sạch bằng khăn mềm ẩm', 'description': 'Sau khi thưởng trà, chỉ cần lau nhẹ bằng khăn microfiber ẩm rồi lau khô lại để mặt sơn luôn sáng bóng.', 'do_note': 'Không dùng dung môi cồn hoặc axeton'},
                    {'title': 'Tránh ánh nắng trực tiếp kéo dài', 'description': 'Nhiệt độ cao và nắng gắt liên tục có thể làm ảnh hưởng đến độ ẩm tự nhiên của cốt gỗ sơn ta.', 'do_note': 'Thích hợp trưng bày trong nhà'},
                    {'title': 'Dùng lót đế cho ấm đun quá nóng', 'description': 'Khay chịu được ấm trà pha thông thường nhưng không nên đặt trực tiếp nồi hoặc bếp điện đang sôi lên bề mặt.', 'do_note': 'Giữ lớp sơn cánh gián luôn trong suốt'},
                    {'title': 'Tránh vật cứng sắc gây trầy xước', 'description': 'Khi di chuyển bộ chén gốm thô đáy, nên nhấc nhẹ thay vì kéo trượt trên mặt khay sơn mài.', 'do_note': 'Duy trì độ bóng gương qua nhiều thập kỷ'},
                ],
                'heritage_metrics': [
                    {'value': '300+ Năm', 'label': 'Di sản sơn mài truyền thống Nam Bộ'},
                    {'value': '18 Lớp sơn', 'label': 'Phủ sơn ta và mài nước thủ công'},
                ],
            },
            'craft': {
                'craft_subtitle': 'HƯƠNG TRẦM THẢO MỘC CỐ ĐÔ',
                'gift_packaging_note': 'Đã bao gồm hộp bảo quản giữ hương & thẻ thông tin bài thuốc thảo mộc',
                'artisan_craft_note': 'Se hoàn toàn bằng tay từ bột trầm dó bầu, quế rừng và thảo mộc tự nhiên xứ Huế — thơm dịu, không hóa chất.',
                'shipping_note': 'Miễn phí giao hàng đóng gói chống ẩm 2 lớp',
                'variant_option_label': 'Quy cách & Thời gian thưởng hương:',
                'specs_tab_label': 'Thông số tác phẩm',
                'process_tab_label': 'Quy trình se hương',
                'care_tab_label': 'Bảo quản hương trầm',
                'gallery': [
                    'https://images.unsplash.com/photo-1506806732259-39c2d0268443?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1515377905703-c4788e51af15?auto=format&fit=crop&w=900&q=80',
                    'https://images.unsplash.com/photo-1602928321679-560bb453f190?auto=format&fit=crop&w=900&q=80',
                ],
                'variants': [
                    {'suffix': 'A', 'name': 'Hộp tiêu chuẩn 60 nén', 'size': 'Cháy 30 phút / nén', 'delta': Decimal('0'), 'weight': 220, 'qty': 28},
                    {'suffix': 'B', 'name': 'Hộp đại 120 nén', 'size': 'Cháy 40 phút / nén', 'delta': Decimal('190000'), 'weight': 420, 'qty': 16},
                    {'suffix': 'C', 'name': 'Bộ quà Cung Đình + Lư', 'size': '180 nén + Đế gốm đồng', 'delta': Decimal('420000'), 'weight': 780, 'qty': 7},
                ],
                'specifications': [
                    {'icon': 'material', 'label': 'THÀNH PHẦN THẢO MỘC', 'title': 'Trầm dó bầu, Quế Trà My & Thảo quả', 'detail': '100% nguyên liệu mộc tự nhiên kết dính bằng vỏ cây bời lời, tuyệt đối không dùng hóa chất tạo mùi hay cuốn tàn.'},
                    {'icon': 'flame', 'label': 'THỜI GIAN CHÁY & TỎA HƯƠNG', 'title': '30 – 45 phút · Khói thanh nhẹ', 'detail': 'Hương thơm trầm ấm dịu ngọt, lan tỏa êm ái trong phòng trà hoặc không gian thiền định mà không gây cay mắt.'},
                    {'icon': 'ruler', 'label': 'QUY CÁCH & TRỌNG LƯỢNG', 'title': '60 – 180 nén · Chiều dài 21cm', 'detail': 'Đóng hộp gỗ / ống tre chống ẩm tinh tế, giữ trọn tinh dầu thảo mộc tự nhiên suốt 24 tháng.'},
                    {'icon': 'hand', 'label': 'PHƯƠNG THỨC SE TAY', 'title': 'Se bột thủ công & Nhuộm chân tăm', 'detail': 'Chân tăm tre vót nhỏ phơi khô, lăn se đều tay rồi bung xòe như đóa hoa ngũ sắc phơi dưới nắng vàng xứ Huế.'},
                    {'icon': 'origin', 'label': 'XUẤT XỨ & DI SẢN', 'title': 'Phường Thủy Xuân, TP. Huế', 'detail': 'Làng hương hơn 300 năm tuổi dưới chân đồi Vọng Cảnh, từng cung tiến hương trầm cho triều đình nhà Nguyễn.'},
                    {'icon': 'care', 'label': 'BẢO QUẢN HƯƠNG TRẦM', 'title': 'Đậy kín nắp & Để nơi khô ráo', 'detail': 'Bảo quản tránh ẩm ướt để nhang bắt lửa đều và lưu giữ trọn vẹn hương tinh dầu trầm quế nguyên bản.'},
                ],
                'crafting_steps': [
                    {'step': '01', 'title': 'Tuyển chọn trầm hương & quế rừng', 'duration': '3 ngày sơ chế', 'description': 'Gỗ trầm dó bầu, vỏ quế Trà My, đinh hương và thảo quả được làm sạch, phơi khô rồi xay nhuyễn thành bột mịn.'},
                    {'step': '02', 'title': 'Phối trộn bài thuốc bắc Cố Đô', 'duration': '1 ngày ủ bột', 'description': 'Trộn bột thảo mộc với keo vỏ cây bời lời tự nhiên theo công thức gia truyền giúp hương thơm sâu và dịu ngọt.'},
                    {'step': '03', 'title': 'Se hương thủ công trên tăm tre', 'duration': 'Se từng nén bằng tay', 'description': 'Nghệ nhân lăn từng que hương đều tròn, chắc bột để khi thắp cháy liền mạch, không tắt giữa chừng.'},
                    {'step': '04', 'title': 'Xòe bó phơi nắng vàng xứ Huế', 'duration': '2 – 3 nắng tự nhiên', 'description': 'Từng bó hương xòe tròn như đóa hoa được hong khô dưới nắng gió miền Trung giúp lưu hương bền lâu tự nhiên.'},
                ],
                'care_guides': [
                    {'title': 'Đậy kín hộp ngay sau khi sử dụng', 'description': 'Hương thảo mộc tự nhiên rất dễ hút ẩm không khí; đậy kín nắp hộp gỗ/ống tre giúp giữ trọn mùi tinh dầu.', 'do_note': 'Tránh để gần khu vực ẩm ướt'},
                    {'title': 'Thắp trong không gian thoáng nhẹ', 'description': 'Đặt đế đốt hương ở nơi tránh gió quạt thổi trực tiếp để làn khói trầm uốn lượn nhẹ nhàng và cháy chậm hơn.', 'do_note': 'Lý tưởng cho phòng trà, bàn thờ, thiền định'},
                    {'title': 'Phơi nắng nhẹ nếu hương bị ẩm', 'description': 'Trong mùa nồm ẩm, có thể phơi nhẹ hương khoảng 15 phút dưới nắng sáng dịu để nhang khô ráo trở lại.', 'do_note': 'Không sấy bằng nhiệt độ quá cao'},
                    {'title': 'Sử dụng đế hoặc lư đốt cách nhiệt', 'description': 'Đặt hương trên lư đồng, đĩa gốm hoặc hộp đốt chuyên dụng nhằm đảm bảo an toàn và thẩm mỹ cho bàn trà.', 'do_note': 'Thu gom tàn sạch gọn sau khi thưởng hương'},
                ],
                'heritage_metrics': [
                    {'value': '300+ Năm', 'label': 'Làng hương tiến vua bên dòng sông Hương'},
                    {'value': '100% Mộc', 'label': 'Thảo mộc tự nhiên không hóa chất'},
                ],
            },
        }

        for idx, p in enumerate(products_info, start=1):
            cat_slug = p['category'].slug
            tpl = category_templates.get(cat_slug, category_templates['pottery'])

            prod, _ = Product.objects.get_or_create(
                slug=p['slug'],
                defaults={
                    'village': p['village'],
                    'artisan': p['artisan'],
                    'category': p['category'],
                    'product_name': p['title'],
                    'description': p['desc'],
                    'base_price': p['price'],
                    'cover_image_url': p['image'],
                    'status': Product.ProductStatus.APPROVED,
                    'published_at': now,
                }
            )
            if p['artisan'] and not prod.artisan:
                prod.artisan = p['artisan']
                prod.save(update_fields=['artisan'])

            # Seed 4 gallery images per product (cover image primary + 3 craft detail views)
            gallery_urls = [p['image']] + [u for u in tpl['gallery'] if u != p['image']][:3]
            for img_order, img_url in enumerate(gallery_urls):
                ProductImage.objects.update_or_create(
                    product=prod,
                    image_url=img_url,
                    defaults={
                        'is_primary': img_order == 0,
                        'display_order': img_order,
                        'alt_text': f"{p['title']} - Góc nhìn {img_order + 1}",
                    },
                )

            # Seed multiple realistic variants per product type
            for v_idx, v_tpl in enumerate(tpl['variants']):
                sku_code = p['sku'] if v_idx == 0 else f"{p['sku']}-{v_tpl['suffix']}"
                variant_price = p['price'] + v_tpl['delta']
                variant, _ = ProductVariant.objects.update_or_create(
                    product=prod,
                    sku=sku_code,
                    defaults={
                        'variant_name': v_tpl['name'],
                        'size': v_tpl['size'],
                        'price': variant_price,
                        'weight_gram': v_tpl['weight'],
                        'is_active': True,
                    },
                )
                Inventory.objects.update_or_create(
                    variant=variant,
                    defaults={'quantity': v_tpl['qty'], 'reserved_quantity': 0},
                )

            # Seed 1-to-1 ProductDetail extension tailored to product category
            compare_price = (p['price'] * Decimal('1.18')).quantize(Decimal('1000'))
            village_prefix = p['village'].slug.split('-')[0].upper()[:3]
            heritage_code = f"LC-{village_prefix}-{idx:03d}"
            ProductDetail.objects.update_or_create(
                product=prod,
                defaults={
                    'heritage_code': heritage_code,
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

            # Table 10 & 11: product_variants & inventory
            for sku, v_name, v_price, stock_qty in p['variants']:
                var_obj, _ = ProductVariant.objects.update_or_create(
                    sku=sku,
                    defaults={
                        'product': prod,
                        'variant_name': v_name,
                        'price': v_price,
                        'is_active': True,
                    }
                )
                seeded_variants.append(var_obj)

                Inventory.objects.update_or_create(
                    variant=var_obj,
                    defaults={'quantity': stock_qty, 'reserved_quantity': 0}
                )

        # =========================================================================
        # 8. WORKSHOPS & SESSIONS (Tables 12 & 13: workshops, workshop_sessions)
        # =========================================================================
        self.stdout.write("8. Seeding workshops and workshop_sessions...")
        workshops_info = [
            {
                'title': 'Vuốt gốm và nung men hỏa biến trên bàn xoay cổ',
                'slug': 'vuot-gom-nung-men-hoa-bien',
                'village': villages['bat-trang'],
                'artisan': artisans['bat-trang'],
                'category': categories['pottery'],
                'duration': 150,
                'price': Decimal('380000.00'),
                'address': 'Xưởng gốm Trần Độ, Làng Gốm Bát Tràng, Gia Lâm, Hà Nội',
                'image': 'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=800&q=80',
                'desc': 'Tự tay làm quen với khối đất sét sông Hồng dẻo mịn trên bàn xoay truyền thống và mang về tác phẩm sau nung.',
            },
            {
                'title': 'Khóa se hương trầm thảo mộc & nghệ thuật thưởng trà cung đình',
                'slug': 'se-huong-tram-hoang-cung',
                'village': villages['thuy-xuan'],
                'artisan': artisan_thuy_xuan,
                'category': categories['craft'],
                'duration': 150,
                'price': Decimal('380000.00'),
                'address': 'Xưởng Tuyết Trầm, 84 Huyền Trân Công Chúa, Thủy Xuân, TP. Huế',
                'image': 'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=800&q=80',
                'desc': 'Trải nghiệm phối trộn 8 vị thảo mộc thuốc bắc cung đình triều Nguyễn, tự tay se tăm hương ngũ sắc rực rỡ, thưởng trà sen và đóng gói hộp trầm hương mang về.',
            },
            {
                'title': 'Trải nghiệm nhuộm chân hương ngũ sắc & tạo dáng quạt hoa',
                'slug': 'nhuom-chan-huong-ngu-sac-thuy-xuan',
                'village': villages['thuy-xuan'],
                'artisan': artisan_tx_2,
                'category': categories['craft'],
                'duration': 90,
                'price': Decimal('150000.00'),
                'address': 'Không gian Xưởng Di sản Thủy Xuân, TP. Huế',
                'image': 'https://images.unsplash.com/photo-1506806732259-39c2d0268443?auto=format&fit=crop&w=800&q=80',
                'desc': 'Thích hợp cho gia đình và nhóm bạn: tự tay nhuộm chân tre ngũ sắc, xếp tạo hình đóa hoa hương rực rỡ và lưu giữ khung hình kỷ niệm xứ Huế.',
            },
            {
                'title': 'Dệt lụa tơ tằm cổ truyền & Nhuộm lá tự nhiên',
                'slug': 'det-lua-to-tam-co-truyen',
                'village': villages['van-phuc'],
                'artisan': artisan_van_phuc,
                'category': categories['silk'],
                'duration': 180,
                'price': Decimal('450000.00'),
                'address': 'Khu dệt thủ công làng lụa Vạn Phúc, Hà Đông, Hà Nội',
                'image': 'https://images.unsplash.com/photo-1617050318658-a9a3175e34cb?auto=format&fit=crop&w=800&q=80',
                'desc': 'Tìm hiểu vòng đời con tằm nhả tơ, trải nghiệm ngồi vào khung cửi cổ điều khiển thoi dệt và tự tay nhuộm khăn lụa tơ tằm bằng sắc tố thảo mộc tự nhiên.',
            },
            {
                'title': 'Kỹ thuật mài nước sơn ta và khảm xà cừ',
                'slug': 'ky-thuat-mai-nuoc-son-ta',
                'village': villages['tuong-binh-hiep'],
                'artisan': artisan_son_mai,
                'category': categories['lacquer'],
                'duration': 120,
                'price': Decimal('320000.00'),
                'address': 'Xưởng mỹ nghệ Tương Bình Hiệp, Thủ Dầu Một, Bình Dương',
                'image': 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=800&q=80',
                'desc': 'Cảm nhận từng lớp sơn ta đa tầng dưới dòng nước trong veo, dùng giấy ráp mài nổi đường nét óng ả của vỏ ốc xà cừ dưới sự dìu dắt tận tình của nghệ nhân.',
            },
        ]

        workshop_templates = {
            'pottery': {
                'experience_badge': 'TRẢI NGHIỆM THỦ CÔNG DI SẢN',
                'heritage_cert_label': 'Chứng nhận Làng nghề 700 năm',
                'gallery_tags': ['Lò nung củi truyền thống', 'Cốt đất sông Hồng'],
                'gallery_images': [
                    {'url': 'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=1000&q=80', 'caption': 'Không gian lò gốm Bát Tràng'},
                    {'url': 'https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=800&q=80', 'caption': '1. Nhào & Vuốt cốt'},
                    {'url': 'https://images.unsplash.com/photo-1615486511484-92e172cc4fe0?auto=format&fit=crop&w=800&q=80', 'caption': '2. Men rạn ngọc cổ'},
                    {'url': 'https://images.unsplash.com/photo-1610701596007-11502861dcfa?auto=format&fit=crop&w=800&q=80', 'caption': '3. Thành phẩm nung củi'},
                ],
                'takeaway_summary': 'Gửi tận tay',
                'price_badge': 'Đã gồm nung củi',
                'included_summary': 'Bao gồm toàn bộ đất sét dẻo, men tro gia truyền, 2 lần nung lò 1.280°C và đóng gói chống sốc.',
                'process_subtitle': 'Mỗi bước đi là một sự đối thoại sâu sắc với văn hóa nghìn năm, từ khối đất vô tri đến tác phẩm gốm rực rỡ qua ngọn lửa.',
                'agenda_steps': [
                    {'step': '01', 'title': 'Hiểu về hồn đất sét', 'description': 'Khám phá tính chất dẻo dai đặc biệt của phù sa trầm tích sông Hồng, học kỹ thuật bóp đất, luyện đất để loại bỏ bọt khí trước khi lên trục.', 'duration': '25 phút khởi đầu', 'highlighted': False},
                    {'step': '02', 'title': 'Vuốt gốm trên bàn xoay', 'description': 'Trực tiếp ngồi bên bàn xoay cổ truyền. Nghệ nhân đặt tay kèm tay (1-kèm-1), hướng dẫn cách lấy tâm, kéo thành bình hoa hoặc tách trà độc bản.', 'duration': '75 phút trọng tâm', 'highlighted': True},
                    {'step': '03', 'title': 'Trang trí & Tráng men cổ', 'description': 'Khắc họa tiết hoa sen, sóng nước mộc bằng que tre gọt nhọn, tự tay nhúng men tro trấu hoặc men rạn ngọc truyền thống của Bát Tràng.', 'duration': '40 phút thẩm mỹ', 'highlighted': False},
                    {'step': '04', 'title': 'Nung củi & Nhận tác phẩm', 'description': 'Xưởng hoàn thiện việc sấy mộc, nung lò gốm ở 1.280°C liên tục và đóng gói hộp chống sốc gửi về tận nhà bạn sau 3–5 ngày hoàn thiện.', 'duration': 'Nhận tại nhà', 'highlighted': False},
                ],
                'preparation_notes': [
                    {'icon': 'clock', 'title': 'Thời gian & Điểm đón', 'description': 'Vui lòng có mặt trước giờ học 15 phút tại xưởng gốm để thưởng trà sen khai vị và chọn tạp dề phù hợp.'},
                    {'icon': 'shirt', 'title': 'Trang phục & Dụng cụ', 'description': 'Khuyên dùng trang phục gọn gàng, móng tay cắt ngắn để dễ cảm nhận đất. Xưởng chuẩn bị sẵn tạp dề vải đũi, khăn lau và toàn bộ dụng cụ.'},
                    {'icon': 'package', 'title': 'Chính sách nung & Giao nhận', 'description': 'Thành phẩm cần 3 ngày phơi mộc tự nhiên và 24 giờ nung lò 1.280°C. Hỗ trợ giao hỏa tốc nội thành và gửi bưu điện toàn quốc.'},
                    {'icon': 'calendar', 'title': 'Chính sách dời lịch & Hoàn hủy', 'description': 'Miễn phí hủy hoặc đổi ca trước 24 giờ kể từ thời điểm bắt đầu. Hủy trong vòng 24 giờ được bảo lưu sang buổi tiếp theo trong 30 ngày.'},
                ],
                'artisan_quote': '“Đất cũng có tính tình như con người. Vuốt gốm không phải dùng sức của bắp tay, mà là sự đồng điệu giữa nhịp thở, độ xoay và xúc cảm nơi đầu ngón tay.”',
                'artisan_lineage': 'Truyền nhân dòng gốm cổ Bát Tràng',
                'artisan_specialty': 'Men rạn & Gốm vuốt',
                'distance_note': 'Cách trung tâm HN 14km',
                'participant_eligibility': 'Người lớn & Trẻ em từ 6 tuổi',
                'station_badge': '1 bàn xoay / người',
                'included_items': [
                    {'label': 'Đất sét trắng & 2 lần nung lò', 'badge': 'Miễn phí'},
                    {'label': 'Đóng gói & chuyển phát thành phẩm', 'badge': 'Miễn phí'},
                    {'label': 'Trà sen Bát Tràng đón tiếp', 'badge': 'Kèm theo'},
                ],
                'booking_policy_note': 'Miễn phí dời lịch hoặc hủy chỗ trước 24 giờ. Đóng gói an toàn và giao miễn phí thành phẩm gốm sau nung tận nhà tại nội thành Hà Nội.',
                'shift_focuses': {
                    9: ('Ca Sáng', 'Vuốt mộc & Tráng men ngọc'),
                    14: ('Ca Chiều', 'Tạo hình & Vẽ họa tiết lam'),
                    18: ('Ca Tối', 'Lớp nghệ nhân chuyên đề'),
                },
            },
            'craft': {
                'experience_badge': 'TRẢI NGHIỆM THẢO MỘC CỐ ĐÔ',
                'heritage_cert_label': 'Chứng nhận Làng hương 300 năm',
                'gallery_tags': ['Trầm hương thảo mộc', 'Nhuộm chân hương ngũ sắc'],
                'gallery_images': [
                    {'url': 'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=1000&q=80', 'caption': 'Sắc màu làng hương Thủy Xuân'},
                    {'url': 'https://images.unsplash.com/photo-1506806732259-39c2d0268443?auto=format&fit=crop&w=800&q=80', 'caption': '1. Phối bột thảo mộc'},
                    {'url': 'https://images.unsplash.com/photo-1515377905703-c4788e51af15?auto=format&fit=crop&w=800&q=80', 'caption': '2. Se hương thủ công'},
                    {'url': 'https://images.unsplash.com/photo-1602928321679-560bb453f190?auto=format&fit=crop&w=800&q=80', 'caption': '3. Xòe hoa phơi nắng'},
                ],
                'takeaway_summary': 'Mang về ngay',
                'price_badge': 'Gồm hộp trầm mang về',
                'included_summary': 'Bao gồm toàn bộ bột trầm dó bầu, thảo mộc cung đình, tăm tre nhuộm, trà sen Huế và hộp mang thành phẩm về ngay.',
                'process_subtitle': 'Từng nén hương trầm là sự hòa quyện tinh tế giữa thảo mộc thiên nhiên xứ Huế và đôi bàn tay dịu dàng của người phụ nữ đất Cố đô.',
                'agenda_steps': [
                    {'step': '01', 'title': 'Nhận diện 8 vị thảo mộc cổ', 'description': 'Khám phá mùi hương nguyên bản của trầm dó bầu, quế Trà My, đinh hương, thảo quả và vỏ bời lời trong bài thuốc bắc cung đình.', 'duration': '20 phút mở đầu', 'highlighted': False},
                    {'step': '02', 'title': 'Phối trộn & Se hương bằng tay', 'description': 'Trực tiếp trộn bột nhang với nước ấm vừa độ dẻo, học kỹ thuật lăn se đều tay trên chân tăm tre mộc dưới sự kèm cặp của nghệ nhân.', 'duration': '60 phút thực hành', 'highlighted': True},
                    {'step': '03', 'title': 'Tạo hình bó hương xòe hoa', 'description': 'Trải nghiệm nhuộm chân tăm ngũ sắc, bó tròn tạo dáng đóa hoa hương rực rỡ và chụp ảnh lưu niệm tại sân phơi đặc trưng Thủy Xuân.', 'duration': '40 phút sáng tạo', 'highlighted': False},
                    {'step': '04', 'title': 'Thưởng trà sen & Đóng gói mang về', 'description': 'Thưởng thức trà sen Huế bên hiên nhà rường, tự tay đóng gói hộp hương trầm của chính bạn làm quà tặng người thân.', 'duration': 'Mang về ngay', 'highlighted': False},
                ],
                'preparation_notes': [
                    {'icon': 'clock', 'title': 'Thời gian & Điểm đón', 'description': 'Có mặt trước 15 phút tại số 84 Huyền Trân Công Chúa, phường Thủy Xuân để đón tiếp bằng nước thảo mộc mát lành.'},
                    {'icon': 'shirt', 'title': 'Trang phục & Chụp ảnh', 'description': 'Gợi ý trang phục sáng màu hoặc áo dài để chụp ảnh nổi bật bên những bó hương ngũ sắc rực rỡ dưới nắng Huế.'},
                    {'icon': 'package', 'title': 'Thành phẩm mang về', 'description': 'Bạn sẽ mang về ngay hộp hương trầm tự tay se cùng 1 bó hương hoa lưu niệm được đóng gói chống ẩm gọn đẹp.'},
                    {'icon': 'calendar', 'title': 'Chính sách dời lịch & Hoàn hủy', 'description': 'Miễn phí hủy hoặc đổi ca trước 24 giờ. Hỗ trợ linh hoạt đổi giờ nếu thời tiết mưa bất chợt tại Huế.'},
                ],
                'artisan_quote': '“Làm hương không chỉ để thơm, mà để giữ lấy sự thanh tịnh trong tâm. Mỗi nén hương mộc gửi trao là một lời chúc bình an xứ Huế.”',
                'artisan_lineage': 'Đời thứ 3 gìn giữ hương trầm cung đình',
                'artisan_specialty': 'Hương trầm & Thảo mộc Huế',
                'distance_note': 'Cách Cầu Tràng Tiền 15 phút',
                'participant_eligibility': 'Người lớn & Trẻ em từ 5 tuổi',
                'station_badge': '1 bàn se hương / người',
                'included_items': [
                    {'label': 'Bột trầm dó bầu & 8 vị thảo mộc', 'badge': 'Miễn phí'},
                    {'label': 'Hộp trầm hương & bó hoa mang về', 'badge': 'Miễn phí'},
                    {'label': 'Trà sen cung đình xứ Huế', 'badge': 'Kèm theo'},
                ],
                'booking_policy_note': 'Miễn phí dời lịch hoặc hủy chỗ trước 24 giờ. Hỗ trợ linh hoạt đổi khung giờ khi thời tiết mưa bất chợt tại Huế.',
                'shift_focuses': {
                    9: ('Ca Sáng', 'Phối bột thảo mộc & Se tăm'),
                    14: ('Ca Chiều', 'Nhuộm ngũ sắc & Xòe hoa hương'),
                    18: ('Ca Tối', 'Thưởng trầm & Trà đạo nhà rường'),
                },
            },
            'silk': {
                'experience_badge': 'TRẢI NGHIỆM DỆT LỤA NGÀN NĂM',
                'heritage_cert_label': 'Chứng nhận Làng lụa 1.000 năm',
                'gallery_tags': ['Khung cửi gỗ cổ truyền', 'Nhuộm thảo mộc tự nhiên'],
                'gallery_images': [
                    {'url': 'https://images.unsplash.com/photo-1617050318658-a9a3175e34cb?auto=format&fit=crop&w=1000&q=80', 'caption': 'Phố lụa cổ Vạn Phúc'},
                    {'url': 'https://images.unsplash.com/photo-1607344645866-009c320b5ab8?auto=format&fit=crop&w=800&q=80', 'caption': '1. Ươm tơ từ kén'},
                    {'url': 'https://images.unsplash.com/photo-1528459801416-a9e53bbf4e17?auto=format&fit=crop&w=800&q=80', 'caption': '2. Đạp khung cửi dệt'},
                    {'url': 'https://images.unsplash.com/photo-1558769132-cb1aea458c5e?auto=format&fit=crop&w=800&q=80', 'caption': '3. Nhuộm sắc lá bàng'},
                ],
                'takeaway_summary': 'Khăn lụa mang về',
                'price_badge': 'Bao gồm khăn tơ tằm',
                'included_summary': 'Bao gồm phôi khăn lụa tơ tằm 100%, nguyên liệu nhuộm củ nâu – lá bàng – chàm tự nhiên và hộp quà mang về.',
                'process_subtitle': 'Lắng nghe tiếng thoi đưa rộn rã trên khung cửi trăm năm và tự tay dệt, nhuộm nên tấm lụa mang sắc màu tự nhiên của riêng bạn.',
                'agenda_steps': [
                    {'step': '01', 'title': 'Khám phá kén tằm & ươm tơ', 'description': 'Tìm hiểu vòng đời con tằm, tự tay rút sợi tơ mảnh từ kén chín trong nồi nước ấm và cảm nhận độ mềm óng tự nhiên.', 'duration': '30 phút tìm hiểu', 'highlighted': False},
                    {'step': '02', 'title': 'Ngồi khung cửi & đưa thoi dệt', 'description': 'Nghệ nhân hướng dẫn từng nhịp đạp chân và phóng thoi trên khung cửi cổ để cảm nhận cách hoa văn lụa vân hình thành.', 'duration': '75 phút trọng tâm', 'highlighted': True},
                    {'step': '03', 'title': 'Nhuộm màu thảo mộc thủ công', 'description': 'Tự tay buộc tạo họa tiết shibori/mây cổ và nhúng nhuộm khăn lụa trong nồi nước sắc củ nâu, lá bàng hoặc chàm tự nhiên.', 'duration': '50 phút sáng tạo', 'highlighted': False},
                    {'step': '04', 'title': 'Xả màu, là hơi & đóng hộp', 'description': 'Hoàn thiện màu sắc trên tấm khăn lụa độc bản của riêng bạn, là phẳng hơi nước và đóng hộp quà mang về ngay sau buổi học.', 'duration': 'Mang về ngay', 'highlighted': False},
                ],
                'preparation_notes': [
                    {'icon': 'clock', 'title': 'Thời gian & Điểm đón', 'description': 'Có mặt trước 15 phút tại Phố Lụa Vạn Phúc, Hà Đông. Thuận tiện di chuyển bằng tàu điện Cát Linh – Hà Đông.'},
                    {'icon': 'shirt', 'title': 'Trang phục & Dụng cụ', 'description': 'Xưởng chuẩn bị tạp dề chống thấm, găng tay nhuộm thảo mộc và đầy đủ dụng cụ buộc nhuộm cho từng học viên.'},
                    {'icon': 'package', 'title': 'Thành phẩm mang về', 'description': 'Mỗi học viên mang về ngay 01 khăn lụa tơ tằm Vạn Phúc do chính tay mình nhuộm và hoàn thiện.'},
                    {'icon': 'calendar', 'title': 'Chính sách dời lịch & Hoàn hủy', 'description': 'Miễn phí hủy hoặc đổi lịch trước 24 giờ; hỗ trợ bảo lưu suất học trong vòng 30 ngày nếu bận đột xuất.'},
                ],
                'artisan_quote': '“Mỗi thước lụa tơ tằm là kết tinh của đất trời và nhịp thở kiên nhẫn của người thợ dệt bên khung cửi.”',
                'artisan_lineage': 'Nghệ nhân Hợp tác xã Lụa cổ Vạn Phúc',
                'artisan_specialty': 'Lụa vân & Nhuộm thảo mộc',
                'distance_note': 'Cách trung tâm HN 10km',
                'participant_eligibility': 'Người lớn & Trẻ em từ 7 tuổi',
                'station_badge': '1 khung dệt / người',
                'included_items': [
                    {'label': 'Phôi khăn lụa tơ tằm Vạn Phúc 100%', 'badge': 'Miễn phí'},
                    {'label': 'Nhuộm lá bàng, củ nâu & là hơi', 'badge': 'Miễn phí'},
                    {'label': 'Hộp quà lụa & trà hoa đón tiếp', 'badge': 'Kèm theo'},
                ],
                'booking_policy_note': 'Miễn phí dời lịch hoặc hủy chỗ trước 24 giờ. Học viên mang về ngay khăn lụa tơ tằm hoàn thiện sau buổi học.',
                'shift_focuses': {
                    9: ('Ca Sáng', 'Ươm tơ kén & Dệt khung cửi cổ'),
                    14: ('Ca Chiều', 'Buộc họa tiết & Nhuộm thảo mộc'),
                    18: ('Ca Tối', 'Lớp hoa văn lụa vân cổ truyền'),
                },
            },
            'lacquer': {
                'experience_badge': 'TRẢI NGHIỆM SƠN MÀI MỸ NGHỆ',
                'heritage_cert_label': 'Chứng nhận Làng sơn mài 300 năm',
                'gallery_tags': ['Sơn ta truyền thống', 'Cẩn xà cừ & vỏ trứng'],
                'gallery_images': [
                    {'url': 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=1000&q=80', 'caption': 'Xưởng sơn mài Tương Bình Hiệp'},
                    {'url': 'https://images.unsplash.com/photo-1579783902614-a3fb3927b675?auto=format&fit=crop&w=800&q=80', 'caption': '1. Cẩn vỏ trứng & xà cừ'},
                    {'url': 'https://images.unsplash.com/photo-1513519245088-0e12902e5a38?auto=format&fit=crop&w=800&q=80', 'caption': '2. Mài nước đa tầng'},
                    {'url': 'https://images.unsplash.com/photo-1578301978693-85fa9c0320b9?auto=format&fit=crop&w=800&q=80', 'caption': '3. Đánh bóng hoàn thiện'},
                ],
                'takeaway_summary': 'Mang về ngay',
                'price_badge': 'Gồm vóc tranh & vật liệu',
                'included_summary': 'Bao gồm cốt vóc gỗ đã thế sơn sẵn, vỏ trứng, mảnh xà cừ, lá vàng quỳ, đá mài nước và hộp đựng tranh mang về.',
                'process_subtitle': 'Kỳ diệu giây phút dùng nước trong mài dần từng lớp sơn ta để ánh vàng quỳ và xà cừ ngũ sắc dần bừng sáng dưới đầu ngón tay.',
                'agenda_steps': [
                    {'step': '01', 'title': 'Tìm hiểu 25 công đoạn sơn ta', 'description': 'Tham quan phòng ủ sơn kín ẩm và lắng nghe nghệ nhân giải mã cách tạo cốt vóc gỗ bền chắc hàng trăm năm.', 'duration': '20 phút tham quan', 'highlighted': False},
                    {'step': '02', 'title': 'Cẩn vỏ trứng & dát vàng quỳ', 'description': 'Tự tay rạn vỏ trứng, gắn mảnh xà cừ theo bản phác thảo hoa sen hoặc phong cảnh Nam Bộ trên tấm vóc gỗ.', 'duration': '50 phút sáng tác', 'highlighted': True},
                    {'step': '03', 'title': 'Mài nước hiển lộ tầng màu', 'description': 'Trải nghiệm công đoạn đặc trưng nhất của sơn mài Việt: mài nhẹ bằng giấy ráp dưới dòng nước để sắc màu ẩn hiện đầy chiều sâu.', 'duration': '35 phút mài nước', 'highlighted': False},
                    {'step': '04', 'title': 'Đánh bóng & Mang tranh về', 'description': 'Đánh bóng bề mặt sơn bằng bột than mịn cho ánh gương lung linh, đóng hộp tranh và mang tác phẩm về trưng bày ngay.', 'duration': 'Mang về ngay', 'highlighted': False},
                ],
                'preparation_notes': [
                    {'icon': 'clock', 'title': 'Thời gian & Điểm đón', 'description': 'Có mặt trước 15 phút tại xưởng mỹ nghệ Tương Bình Hiệp, Thủ Dầu Một (cách TP.HCM khoảng 50 phút di chuyển).'},
                    {'icon': 'shirt', 'title': 'Trang phục & An toàn', 'description': 'Sử dụng sơn hoàn thiện an toàn cho người mới, cung cấp đầy đủ tạp dề, găng tay và khăn sạch tại bàn thực hành.'},
                    {'icon': 'package', 'title': 'Thành phẩm mang về', 'description': 'Mang về ngay tác phẩm tranh/đế lót ly sơn mài cẩn ốc kích thước 20×20cm do chính bạn hoàn thiện.'},
                    {'icon': 'calendar', 'title': 'Chính sách dời lịch & Hoàn hủy', 'description': 'Miễn phí hủy hoặc đổi lịch trước 24 giờ kể từ giờ học; bảo lưu học phí trong 30 ngày.'},
                ],
                'artisan_quote': '“Sơn mài dạy ta chữ Nhẫn. Phải đợi đủ ngày ủ ẩm, mài nhẹ từng lớp dưới dòng nước thì vẻ đẹp sâu lắng mới chịu hé lộ.”',
                'artisan_lineage': 'Nghệ nhân gạo cội Tương Bình Hiệp',
                'artisan_specialty': 'Sơn ta & Cẩn ốc xà cừ',
                'distance_note': 'Cách TP.HCM ~35km',
                'participant_eligibility': 'Người lớn & Trẻ em từ 8 tuổi',
                'station_badge': '1 bàn vóc sơn / người',
                'included_items': [
                    {'label': 'Cốt vóc gỗ thế sơn, vỏ trứng & xà cừ', 'badge': 'Miễn phí'},
                    {'label': 'Lá vàng quỳ, đá mài & hộp đựng tranh', 'badge': 'Miễn phí'},
                    {'label': 'Trà thảo mộc Nam Bộ đón tiếp', 'badge': 'Kèm theo'},
                ],
                'booking_policy_note': 'Miễn phí dời lịch hoặc hủy chỗ trước 24 giờ. Xưởng cung cấp sơn an toàn cho người mới và đóng hộp mang tác phẩm về ngay.',
                'shift_focuses': {
                    9: ('Ca Sáng', 'Cẩn vỏ trứng & Dát vàng quỳ'),
                    14: ('Ca Chiều', 'Mài nước đa tầng & Đánh bóng'),
                    18: ('Ca Tối', 'Lớp kỹ nghệ khảm ốc chuyên sâu'),
                },
            },
        }

        now = timezone.now()
        for idx, w in enumerate(workshops_info, start=1):
            cat_slug = w['category'].slug
            wtpl = workshop_templates.get(cat_slug, workshop_templates['pottery'])

            wk_obj, _ = Workshop.objects.get_or_create(
                slug=w['slug'],
                defaults={
                    'village': w['village'],
                    'artisan': w['artisan'],
                    'category': w['category'],
                    'workshop_name': w['title'],
                    'description': w['desc'],
                    'duration_minutes': w['duration'],
                    'price_per_person': w['price'],
                    'location_address': w['address'],
                    'cover_image_url': w['image'],
                    'status': Workshop.WorkshopStatus.APPROVED,
                }
            )

            if w['artisan'] and not wk_obj.artisan:
                wk_obj.artisan = w['artisan']
                wk_obj.save(update_fields=['artisan'])

            # Seed 7 consecutive days x 3 shifts (09:00, 14:00, 18:00) with realistic availability
            cap = 8 if cat_slug == 'pottery' else 10
            shift_focuses = wtpl['shift_focuses']
            # (day_offset, [(hour, booked, is_full)])
            schedule_plan = [
                (1, [(9, cap - 3, False), (14, cap - 5, False), (18, cap, True)]),
                (2, [(9, cap - 2, False), (14, cap - 4, False), (18, cap - 2, False)]),
                (3, [(9, cap - 4, False), (14, cap - 6, False), (18, cap, True)]),
                (4, [(9, cap - 6, False), (14, cap - 5, False), (18, cap - 3, False)]),
                (5, [(9, cap, True), (14, cap, True), (18, cap, True)]),
                (6, [(9, cap, True), (14, cap, True), (18, cap, True)]),
                (7, [(9, cap - 3, False), (14, cap - 4, False), (18, cap, True)]),
            ]
            for day_offset, day_shifts in schedule_plan:
                for shift_hour, booked, is_full in day_shifts:
                    start_dt = (now + timedelta(days=day_offset)).replace(
                        hour=shift_hour, minute=0, second=0, microsecond=0
                    )
                    end_dt = start_dt + timedelta(minutes=w['duration'])
                    s_label, s_focus = shift_focuses[shift_hour]
                    WorkshopSession.objects.update_or_create(
                        workshop=wk_obj,
                        start_at=start_dt,
                        defaults={
                            'end_at': end_dt,
                            'capacity': cap,
                            'booked_participants': max(0, booked),
                            'price_per_person': w['price'],
                            'shift_label': s_label,
                            'session_focus': s_focus,
                            'status': (
                                WorkshopSession.SessionStatus.FULL
                                if is_full
                                else WorkshopSession.SessionStatus.OPEN
                            ),
                        },
                    )

            # Seed 1-to-1 WorkshopDetail record
            village_prefix = w['village'].slug.split('-')[0].upper()[:2]
            ws_code = f"WS-{village_prefix}-{idx:02d}"
            gallery = [{'url': w['image'], 'caption': wtpl['gallery_images'][0]['caption']}] + [
                g for g in wtpl['gallery_images'][1:4]
            ]
            WorkshopDetail.objects.update_or_create(
                workshop=wk_obj,
                defaults={
                    'workshop_code': ws_code,
                    'experience_badge': wtpl['experience_badge'],
                    'heritage_cert_label': wtpl['heritage_cert_label'],
                    'gallery_tags': wtpl['gallery_tags'],
                    'gallery_images': gallery,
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

        # =========================================================================
        # 9. WORKSHOP BOOKINGS (Table 14: workshop_bookings)
        # =========================================================================
        self.stdout.write("9. Seeding workshop_bookings...")
        booking_data = [
            ('BK-202611-001', seeded_sessions[0], primary_tourist, 2, Decimal('380000.00'), WorkshopBooking.BookingStatus.CHECKED_IN),
            ('BK-202611-002', seeded_sessions[1], primary_tourist, 2, Decimal('380000.00'), WorkshopBooking.BookingStatus.CONFIRMED),
            ('BK-202611-003', seeded_sessions[2], tourists[1], 1, Decimal('380000.00'), WorkshopBooking.BookingStatus.PENDING),
            ('BK-202611-004', seeded_sessions[3], tourists[2], 2, Decimal('260000.00'), WorkshopBooking.BookingStatus.CONFIRMED),
        ]
        seeded_bookings = []
        for b_code, sess, user, count, price, st in booking_data:
            total_b = price * count
            bk, _ = WorkshopBooking.objects.update_or_create(
                booking_code=b_code,
                defaults={
                    'session': sess,
                    'user': user,
                    'participant_count': count,
                    'unit_price': price,
                    'total_amount': total_b,
                    'status': st,
                    'special_request': 'Xin chuẩn bị bàn xoay góc cửa sổ' if '002' in b_code else None,
                }
            )
            seeded_bookings.append(bk)

        # =========================================================================
        # 10. CARTS & CART ITEMS (Tables 16 & 17: carts, cart_items)
        # =========================================================================
        self.stdout.write("10. Seeding carts and cart_items...")
        for u in tourists:
            cart, _ = Cart.objects.get_or_create(user=u)
            if u == primary_tourist and len(seeded_variants) >= 2:
                CartItem.objects.update_or_create(cart=cart, variant=seeded_variants[0], defaults={'quantity': 1})
                CartItem.objects.update_or_create(cart=cart, variant=seeded_variants[1], defaults={'quantity': 2})

        # =========================================================================
        # 11. ORDERS, VENDOR ORDERS, ORDER ITEMS (Tables 18, 19, 20)
        # =========================================================================
        self.stdout.write("11. Seeding orders, vendor_orders, and order_items...")
        orders_config = [
            {
                'order_code': 'ORD-202611-001',
                'user': primary_tourist,
                'status': Order.OrderStatus.COMPLETED,
                'payment_status': Order.PaymentStatus.PAID,
                'recipient_name': 'Nguyễn Hà',
                'recipient_phone': '0987654321',
                'shipping_address': 'Số 12 Tràng Tiền, Hoàn Kiếm, Hà Nội',
                'subtotal': Decimal('3500000.00'),
                'shipping_fee': Decimal('30000.00'),
                'total_amount': Decimal('3530000.00'),
                'vendor_orders': [
                    {
                        'code': 'VO-BT-001',
                        'village': villages['bat-trang'],
                        'status': VendorOrder.VendorOrderStatus.COMPLETED,
                        'payment_status': Order.PaymentStatus.PAID,
                        'subtotal': Decimal('2850000.00'),
                        'shipping_fee': Decimal('30000.00'),
                        'total_amount': Decimal('2880000.00'),
                        'tracking_code': 'VNPOST-882391',
                        'items': [
                            (seeded_variants[0], 'Bình Gốm Men Ngọc Thăng Long', 'Men ngọc cổ (Cao 30cm)', 'BT-POT-001', Decimal('2850000.00'), 1),
                        ]
                    },
                    {
                        'code': 'VO-VP-001',
                        'village': villages['van-phuc'],
                        'status': VendorOrder.VendorOrderStatus.COMPLETED,
                        'payment_status': Order.PaymentStatus.PAID,
                        'subtotal': Decimal('650000.00'),
                        'shipping_fee': Decimal('0.00'),
                        'total_amount': Decimal('650000.00'),
                        'tracking_code': 'GHN-119283',
                        'items': [
                            (seeded_variants[2], 'Khăn Lụa Vạn Phúc Họa Tiết Mây', 'Màu cánh sen (180x60cm)', 'VP-SILK-001', Decimal('650000.00'), 1),
                        ]
                    }
                ]
            },
            {
                'order_code': 'ORD-202611-002',
                'user': tourists[1],
                'status': Order.OrderStatus.SHIPPED,
                'payment_status': Order.PaymentStatus.PAID,
                'recipient_name': 'Lê Thúy An',
                'recipient_phone': '0987654322',
                'shipping_address': '45 Lê Duẩn, Bến Nghé, Quận 1, TP. HCM',
                'subtotal': Decimal('3200000.00'),
                'shipping_fee': Decimal('30000.00'),
                'total_amount': Decimal('3230000.00'),
                'vendor_orders': [
                    {
                        'code': 'VO-BT-002',
                        'village': villages['bat-trang'],
                        'status': VendorOrder.VendorOrderStatus.SHIPPED,
                        'payment_status': Order.PaymentStatus.PAID,
                        'subtotal': Decimal('3200000.00'),
                        'shipping_fee': Decimal('30000.00'),
                        'total_amount': Decimal('3230000.00'),
                        'tracking_code': 'VTP-992102',
                        'items': [
                            (seeded_variants[1], 'Bình Gốm Men Ngọc Thăng Long', 'Men rạn hoa lam (Cao 35cm)', 'BT-POT-002', Decimal('3200000.00'), 1),
                        ]
                    }
                ]
            },
            {
                'order_code': 'ORD-202611-003',
                'user': tourists[2],
                'status': Order.OrderStatus.PENDING,
                'payment_status': Order.PaymentStatus.UNPAID,
                'recipient_name': 'Trần Quang Khải',
                'recipient_phone': '0987654323',
                'shipping_address': '108 Bạch Đằng, Hải Châu, Đà Nẵng',
                'subtotal': Decimal('420000.00'),
                'shipping_fee': Decimal('30000.00'),
                'total_amount': Decimal('450000.00'),
                'vendor_orders': [
                    {
                        'code': 'VO-TX-001',
                        'village': villages['thuy-xuan'],
                        'status': VendorOrder.VendorOrderStatus.PENDING,
                        'payment_status': Order.PaymentStatus.UNPAID,
                        'subtotal': Decimal('420000.00'),
                        'shipping_fee': Decimal('30000.00'),
                        'total_amount': Decimal('450000.00'),
                        'tracking_code': None,
                        'items': [
                            (seeded_variants[4], 'Hộp Hương Trầm Thủy Xuân Cung Đình', 'Hộp gỗ 100 nén trầm cao cấp', 'TX-INC-001', Decimal('420000.00'), 1),
                        ]
                    }
                ]
            },
        ]

        seeded_orders = []
        seeded_vendor_orders = []
        for o_cfg in orders_config:
            order_obj, _ = Order.objects.update_or_create(
                order_code=o_cfg['order_code'],
                defaults={
                    'user': o_cfg['user'],
                    'subtotal': o_cfg['subtotal'],
                    'shipping_fee': o_cfg['shipping_fee'],
                    'discount_amount': Decimal('0.00'),
                    'total_amount': o_cfg['total_amount'],
                    'recipient_name': o_cfg['recipient_name'],
                    'recipient_phone': o_cfg['recipient_phone'],
                    'shipping_address': o_cfg['shipping_address'],
                    'status': o_cfg['status'],
                    'payment_status': o_cfg['payment_status'],
                    'placed_at': now - timedelta(days=2),
                }
            )
            seeded_orders.append(order_obj)

            for vo_cfg in o_cfg['vendor_orders']:
                vo_obj, _ = VendorOrder.objects.update_or_create(
                    vendor_order_code=vo_cfg['code'],
                    defaults={
                        'order': order_obj,
                        'village': vo_cfg['village'],
                        'subtotal': vo_cfg['subtotal'],
                        'shipping_fee': vo_cfg['shipping_fee'],
                        'discount_amount': Decimal('0.00'),
                        'total_amount': vo_cfg['total_amount'],
                        'status': vo_cfg['status'],
                        'payment_status': vo_cfg['payment_status'],
                        'recipient_name': o_cfg['recipient_name'],
                        'recipient_phone': o_cfg['recipient_phone'],
                        'shipping_address': o_cfg['shipping_address'],
                        'tracking_code': vo_cfg.get('tracking_code'),
                    }
                )
                seeded_vendor_orders.append(vo_obj)

                for var, p_name, v_name, sku, price, qty in vo_cfg['items']:
                    OrderItem.objects.update_or_create(
                        order=order_obj,
                        vendor_order=vo_obj,
                        variant=var,
                        defaults={
                            'product_name_snapshot': p_name,
                            'variant_name_snapshot': v_name,
                            'sku_snapshot': sku,
                            'unit_price': price,
                            'quantity': qty,
                            'line_total': price * qty,
                        }
                    )

        # =========================================================================
        # 12. PAYMENTS & REFUNDS (Tables 21, 22, 23: payments, refund_policies, refunds)
        # =========================================================================
        self.stdout.write("12. Seeding payments, refund_policies, and refunds...")
        # Refund Policies
        pol_prod, _ = RefundPolicy.objects.update_or_create(
            policy_name='Chính sách đổi trả sản phẩm thủ công 7 ngày',
            defaults={
                'village': villages['bat-trang'],
                'artisan': artisan_profile,
                'title': 'Lửa lò ngàn năm và bí mật giữ nhiệt trong lòng đất Bát Tràng',
                'summary': 'Nghệ nhân Bát Tràng kể chuyện giữ hồn đất phù sa sông Hồng qua những lần canh củi suốt ba ngày ba đêm để tạo nên màu men tro độc bản.',
                'content': (
                    'Trong gian nhà cổ phảng phất mùi củi nung và hơi ẩm của đất sét ven đê sông Hồng, '
                    'Nghệ nhân ưu tú Trần Văn Độ cẩn trọng nâng niu chiếc bình men tro thời Lý vừa ra lò. '
                    'Gần nửa thế kỷ qua, đôi bàn tay gân guốc ấy chưa bao giờ ngơi nghỉ trong hành trình tìm lại '
                    'hồn cốt của gốm Việt cổ. Mỗi mẻ nung ở 1.300 độ C kéo dài suốt 72 giờ đòi hỏi sự cảm nhận '
                    'tinh tế bằng mắt nhìn sắc lửa và tai lắng nghe tiếng thở của lò bầu...'
                ),
                'cover_image_url': 'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=1200&q=80',
                'status': CraftStory.StoryStatus.APPROVED,
                'published_at': timezone.now(),
            }
        )

        CraftStory.objects.get_or_create(
            slug='hon-dat-hon-cay-nguoi-tho-se-huong-co-do',
            defaults={
                'village': villages['thuy-xuan'],
                'artisan': artisan_thuy_xuan,
                'title': 'Hồn đất, hồn cây và tấm lòng người thợ se hương cố đô',
                'summary': 'Khác với hương công nghiệp, người làng Thủy Xuân chuộng cái mộc tự nhiên của vỏ cây rừng, rễ hương bài và bột quế thơm nồng.',
                'content': (
                    'Khác với hương công nghiệp, người làng Thủy Xuân chuộng cái mộc tự nhiên của vỏ cây rừng, '
                    'rễ hương bài và bột quế thơm nồng. Mỗi que hương được se bằng cả sự thành kính, hong khô '
                    'dưới nắng trời miền Trung để đượm lại làn khói thanh khiết dâng lên tổ tiên.\n\n'
                    'Màu đỏ son, vàng nghệ, lục thẫm, tím biếc và xanh lam của từng tăm hương không chỉ làm bừng sáng '
                    'cả khúc đường Huyền Trân Công Chúa, mà còn thể hiện triết lý ngũ hành tương sinh, gói trọn '
                    'cốt cách tao nhã của con người xứ Huế.'
                ),
                'cover_image_url': 'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=1200&q=80',
                'status': CraftStory.StoryStatus.APPROVED,
                'published_at': timezone.now(),
            }
        )

        CraftStory.objects.get_or_create(
            slug='tieng-thoi-det-lua-sa-van-phuc',
            defaults={
                'village': villages['van-phuc'],
                'artisan': artisan_van_phuc,
                'title': 'Tiếng thoi dệt lụa sa qua bao thăng trầm phố lụa Vạn Phúc',
                'summary': 'Ký ức về những tấm lụa tiến vua và kỹ thuật hoa văn chìm tinh xảo lưu truyền từ đời bà sang đời cháu tại làng cổ Hà Đông.',
                'content': (
                    'Dọc con đường rợp sắc ô của làng cổ Vạn Phúc, nhịp lách cách đều đặn từ khung cửi gỗ '
                    'vẫn ngân vang như nhịp thở ngàn năm của đất Thăng Long. Để dệt nên một tấm lụa vân '
                    'mềm mại, mát mùa hè và ấm mùa đông, người thợ phải chọn lọc từng kén tơ trắng nõn, '
                    'ươm tơ khéo léo và căn chỉnh hàng nghìn sợi dọc bằng kinh nghiệm cha truyền con nối...'
                ),
                'cover_image_url': 'https://images.unsplash.com/photo-1617050318658-a9a3175e34cb?auto=format&fit=crop&w=1200&q=80',
                'status': CraftStory.StoryStatus.APPROVED,
                'published_at': timezone.now(),
            }
        )

        # Payments for Orders
        pm_ord1, _ = Payment.objects.update_or_create(
            payment_code='PAY-ORD-001',
            defaults={
                'order': seeded_orders[0],
                'payment_method': 'VNPAY',
                'amount': seeded_orders[0].total_amount,
                'status': Payment.PaymentRecordStatus.SUCCESS,
                'provider_transaction_id': 'VNPAY-TRANS-9901',
                'paid_at': now - timedelta(days=2),
            }
        )
        Payment.objects.update_or_create(
            payment_code='PAY-ORD-002',
            defaults={
                'order': seeded_orders[1],
                'payment_method': 'ZALOPAY',
                'amount': seeded_orders[1].total_amount,
                'status': Payment.PaymentRecordStatus.SUCCESS,
                'provider_transaction_id': 'ZALO-TRANS-8812',
                'paid_at': now - timedelta(days=1),
            }
        )

        # Payments for Bookings
        Payment.objects.update_or_create(
            payment_code='PAY-BK-001',
            defaults={
                'booking': seeded_bookings[0],
                'payment_method': 'VNPAY',
                'amount': seeded_bookings[0].total_amount,
                'status': Payment.PaymentRecordStatus.SUCCESS,
                'provider_transaction_id': 'VNPAY-BK-1001',
                'paid_at': now - timedelta(days=3),
            }
        )

        # Refund Record
        Refund.objects.update_or_create(
            refund_code='REF-202611-001',
            defaults={
                'payment': pm_ord1,
                'vendor_order': seeded_vendor_orders[1],
                'refund_policy': pol_prod,
                'requested_by': primary_tourist,
                'amount_requested': Decimal('200000.00'),
                'amount_approved': Decimal('200000.00'),
                'reason': 'Hỗ trợ khách hàng do chậm giao hàng so với dự kiến 1 ngày.',
                'admin_note': 'Đã hoàn tiền bồi thường vào ví khách.',
                'status': Refund.RefundStatus.COMPLETED,
            }
        )

        # =========================================================================
        # 13. REVIEWS (Table 15: reviews)
        # =========================================================================
        self.stdout.write("13. Seeding reviews...")
        Review.objects.update_or_create(
            user=primary_tourist,
            product=seeded_products[0],
            defaults={
                'rating': 5,
                'title': 'Men ngọc tuyệt đẹp, đúng chuẩn cổ vật thời Lý!',
                'content': 'Tôi rất ấn tượng với sắc men ngọc bích của chiếc bình. Tác phẩm tinh xảo, đóng gói nhiều lớp mút xốp rất cẩn thận.',
                'status': Review.ReviewStatus.VISIBLE,
            }
        )
        Review.objects.update_or_create(
            user=primary_tourist,
            booking=seeded_bookings[0],
            defaults={
                'rating': 5,
                'title': 'Trải nghiệm vuốt gốm tuyệt vời cùng nghệ nhân!',
                'content': 'Bác Độ hướng dẫn từng bước rất nhiệt tình, giải thích cặn kẽ về đất sét sông Hồng. Rất đáng trải nghiệm.',
                'status': Review.ReviewStatus.VISIBLE,
            }
        )

        # =========================================================================
        # 14. RECOMMENDATIONS & PREFERENCES (Tables 24, 25, 30: preferences, interactions, favorites)
        # =========================================================================
        self.stdout.write("14. Seeding user_preferences, user_interactions, and favorites...")
        UserPreference.objects.update_or_create(
            user=primary_tourist,
            defaults={
                'preferred_categories': ['pottery', 'silk'],
                'preferred_activities': ['workshop', 'shopping'],
                'preferred_provinces': ['Hà Nội', 'Thừa Thiên Huế'],
                'min_budget': Decimal('200000.00'),
                'max_budget': Decimal('5000000.00'),
                'preferred_language': 'vi',
            }
        )

        # UserInteractions
        interactions_samples = [
            (primary_tourist, UserInteraction.TargetType.PRODUCT, seeded_products[0].product_id, UserInteraction.ActionType.VIEW),
            (primary_tourist, UserInteraction.TargetType.PRODUCT, seeded_products[0].product_id, UserInteraction.ActionType.PURCHASE),
            (primary_tourist, UserInteraction.TargetType.WORKSHOP, 1, UserInteraction.ActionType.BOOKING),
            (tourists[1], UserInteraction.TargetType.VILLAGE, villages['bat-trang'].village_id, UserInteraction.ActionType.VIEW),
        ]
        for u, t_type, t_id, a_type in interactions_samples:
            UserInteraction.objects.get_or_create(
                user=u,
                target_type=t_type,
                target_id=t_id,
                action_type=a_type,
                defaults={'metadata': {'source': 'home_feed'}}
            )

        # Favorites
        Favorite.objects.update_or_create(
            user=primary_tourist,
            target_type=Favorite.TargetType.PRODUCT,
            target_id=seeded_products[0].product_id,
        )
        Favorite.objects.update_or_create(
            user=primary_tourist,
            target_type=Favorite.TargetType.VILLAGE,
            target_id=villages['bat-trang'].village_id,
        )

        # =========================================================================
        # 15. CHATBOT (Tables 26, 27, 28, 29: chat_sessions, chat_messages, knowledge_sources, knowledge_chunks)
        # =========================================================================
        self.stdout.write("15. Seeding chatbot sessions, messages, and knowledge base...")
        ks, _ = KnowledgeSource.objects.update_or_create(
            source_title='Cẩm nang di sản làng nghề thủ công Việt Nam',
            defaults={
                'source_type': 'HERITAGE_DOC',
                'source_content': 'Tài liệu tra cứu văn hóa làng nghề truyền thống Bát Tràng, Thủy Xuân, Vạn Phúc.',
                'related_village': villages['bat-trang'],
                'related_story': stories['tran-tich-ngan-nam-men-gom-viet'],
                'status': KnowledgeSource.KnowledgeStatus.APPROVED,
                'approved_by': admin_user,
                'approved_at': now,
            }
        )

        chunks_data = [
            (1, 'Làng Gốm Bát Tràng nằm bên tả ngạn sông Hồng thuộc huyện Gia Lâm, Hà Nội. Làng có lịch sử từ thế kỷ 14 thời nhà Lý - Trần, nổi danh với các dòng men rạn, men ngọc, men lam đặc sắc.'),
            (2, 'Làng Hương Thủy Xuân tọa lạc dưới chân đồi Vọng Cảnh, TP. Huế, có tuổi đời hơn 700 năm. Hương trầm Thủy Xuân làm từ bài thuốc bắc cung đình, bột trầm dó bầu nguyên chất thơm dịu thanh khiết.'),
            (3, 'Làng Lụa Vạn Phúc (Hà Đông) đã hơn 1000 năm tuổi, nức tiếng với lụa vân mềm mại mùa hè mát mẻ, mùa đông giữ ấm, từng là vật phẩm tiến vua triều Nguyễn.'),
        ]
        for idx, text in chunks_data:
            KnowledgeChunk.objects.update_or_create(
                knowledge_source=ks,
                chunk_index=idx,
                defaults={'chunk_content': text, 'token_count': len(text.split())}
            )

        self.stdout.write("8. Seeding per-village RefundPolicies (WORKSHOP & PRODUCT)...")
        village_policies_spec = [
            # Bát Tràng: Workshop >=24h 100%, <24h 50%; Product 95%
            (
                villages['bat-trang'],
                'Chính sách hoàn tiền Workshop Bát Tràng (trước 24h)',
                RefundPolicy.AppliesTo.WORKSHOP,
                24,
                Decimal('100.00'),
                Decimal('0.00'),
                'Hủy trước 24 giờ so với giờ học: hoàn 100% học phí.',
            ),
            (
                villages['bat-trang'],
                'Chính sách hoàn tiền Workshop Bát Tràng (dưới 24h)',
                RefundPolicy.AppliesTo.WORKSHOP,
                0,
                Decimal('50.00'),
                Decimal('0.00'),
                'Hủy trong vòng dưới 24 giờ trước giờ học: hoàn 50% (hỗ trợ chi phí đất sét & lò nung).',
            ),
            (
                villages['bat-trang'],
                'Chính sách hoàn tiền đơn hàng Gốm Bát Tràng',
                RefundPolicy.AppliesTo.PRODUCT,
                None,
                Decimal('95.00'),
                Decimal('0.00'),
                'Hoàn 95% giá trị tác phẩm gốm (+ 100% phí vận chuyển) khi hủy đơn đã thanh toán trước khi giao shipper.',
            ),
            # Vạn Phúc: Workshop >=48h 100%, <48h 40%; Product 90%
            (
                villages['van-phuc'],
                'Chính sách hoàn tiền Workshop Lụa Vạn Phúc (trước 48h)',
                RefundPolicy.AppliesTo.WORKSHOP,
                48,
                Decimal('100.00'),
                Decimal('0.00'),
                'Hủy trước 48 giờ so với giờ học: hoàn 100% học phí.',
            ),
            (
                villages['van-phuc'],
                'Chính sách hoàn tiền Workshop Lụa Vạn Phúc (dưới 48h)',
                RefundPolicy.AppliesTo.WORKSHOP,
                0,
                Decimal('40.00'),
                Decimal('0.00'),
                'Hủy trong vòng dưới 48 giờ trước giờ học: hoàn 40% (hỗ trợ nguyên liệu tơ tằm & lá nhuộm chuẩn bị sẵn).',
            ),
            (
                villages['van-phuc'],
                'Chính sách hoàn tiền đơn hàng Lụa Vạn Phúc',
                RefundPolicy.AppliesTo.PRODUCT,
                None,
                Decimal('90.00'),
                Decimal('0.00'),
                'Hoàn 90% giá trị tác phẩm lụa (+ 100% phí vận chuyển) khi hủy đơn trước khi bàn giao vận chuyển.',
            ),
            # Thủy Xuân: Workshop >=24h 100%, <24h 60%; Product 100%
            (
                villages['thuy-xuan'],
                'Chính sách hoàn tiền Workshop Hương Thủy Xuân (trước 24h)',
                RefundPolicy.AppliesTo.WORKSHOP,
                24,
                Decimal('100.00'),
                Decimal('0.00'),
                'Hủy trước 24 giờ: hoàn 100% học phí trải nghiệm.',
            ),
            (
                villages['thuy-xuan'],
                'Chính sách hoàn tiền Workshop Hương Thủy Xuân (dưới 24h)',
                RefundPolicy.AppliesTo.WORKSHOP,
                0,
                Decimal('60.00'),
                Decimal('0.00'),
                'Hủy trong vòng dưới 24 giờ: hoàn 60% học phí.',
            ),
            (
                villages['thuy-xuan'],
                'Chính sách hoàn tiền đơn hàng Hương Thủy Xuân',
                RefundPolicy.AppliesTo.PRODUCT,
                None,
                Decimal('100.00'),
                Decimal('0.00'),
                'Hoàn 100% giá trị đơn hàng khi hủy trước khi giao vận chuyển.',
            ),
        ]
        for v_obj, pname, app_to, hrs, pct, fee, desc in village_policies_spec:
            RefundPolicy.objects.update_or_create(
                village=v_obj,
                policy_name=pname,
                defaults={
                    'applies_to': app_to,
                    'hours_before_start': hrs,
                    'refund_percentage': pct,
                    'fixed_fee': fee,
                    'description': desc,
                    'effective_from': now - timedelta(days=30),
                    'status': 'ACTIVE',
                },
            )

        self.stdout.write("9. Seeding sample orders (all 5 statuses), refund request, workshop bookings & favorites...")
        bt_var = ProductVariant.objects.filter(sku='BT-POT-002').first()
        vp_var = ProductVariant.objects.filter(sku='VP-SILK-001').first()
        tx_var = ProductVariant.objects.filter(sku='TX-INC-001').first()

        demo_orders_spec = [
            # 1. PENDING + UNPAID (VNPAY, còn 28 phút để test Thanh toán ngay & Hủy đơn)
            {
                'code': 'ORD-DEMO-TX01',
                'village': villages['thuy-xuan'],
                'variant': tx_var,
                'qty': 2,
                'shipping_method': Order.ShippingMethod.STANDARD,
                'shipping_fee': Decimal('30000.00'),
                'payment_method': 'VNPAY',
                'status': Order.OrderStatus.PENDING,
                'payment_status': Order.PaymentStatus.UNPAID,
                'tracking_code': None,
                'days_ago': 0,
                'paid': False,
                'expires_at': now + timedelta(minutes=28),
            },
            # 2. CONFIRMED + PAID (VNPAY, test Hủy đơn đã thanh toán & gửi yêu cầu hoàn tiền theo RefundPolicy Bát Tràng 95%)
            {
                'code': 'ORD-DEMO-BT02',
                'village': villages['bat-trang'],
                'variant': bt_var,
                'qty': 1,
                'shipping_method': Order.ShippingMethod.EXPRESS,
                'shipping_fee': Decimal('60000.00'),
                'payment_method': 'VNPAY',
                'status': Order.OrderStatus.CONFIRMED,
                'payment_status': Order.PaymentStatus.PAID,
                'tracking_code': None,
                'days_ago': 1,
                'paid': True,
                'expires_at': None,
            },
            # 3. SHIPPED (COD, test nút "✓ Đã nhận hàng" -> chuyển thẳng COMPLETED + tự PAID)
            {
                'code': 'ORD-DEMO-BT01',
                'village': villages['bat-trang'],
                'variant': bt_var,
                'qty': 2,
                'shipping_method': Order.ShippingMethod.EXPRESS,
                'shipping_fee': Decimal('60000.00'),
                'payment_method': 'COD',
                'status': Order.OrderStatus.SHIPPED,
                'payment_status': Order.PaymentStatus.UNPAID,
                'tracking_code': 'GHN-BT-889241',
                'days_ago': 3,
                'paid': False,
                'expires_at': None,
            },
            # 4. COMPLETED + PAID (test Đánh giá sản phẩm + thanh trạng thái 4/4 xanh)
            {
                'code': 'ORD-DEMO-VP01',
                'village': villages['van-phuc'],
                'variant': vp_var,
                'qty': 1,
                'shipping_method': Order.ShippingMethod.STANDARD,
                'shipping_fee': Decimal('30000.00'),
                'payment_method': 'VNPAY',
                'status': Order.OrderStatus.COMPLETED,
                'payment_status': Order.PaymentStatus.PAID,
                'tracking_code': 'GHTK-VP-552109',
                'days_ago': 12,
                'paid': True,
                'expires_at': None,
            },
            # 5. CANCELLED + PAID với Refund(REQUESTED) có sẵn để Admin test duyệt hoàn tiền
            {
                'code': 'ORD-DEMO-VP02',
                'village': villages['van-phuc'],
                'variant': vp_var,
                'qty': 1,
                'shipping_method': Order.ShippingMethod.STANDARD,
                'shipping_fee': Decimal('30000.00'),
                'payment_method': 'VNPAY',
                'status': Order.OrderStatus.CANCELLED,
                'payment_status': Order.PaymentStatus.PAID,
                'tracking_code': None,
                'days_ago': 2,
                'paid': True,
                'expires_at': None,
                'seed_refund': True,
            },
        ]

        for spec in demo_orders_spec:
            var_obj = spec['variant']
            if not var_obj:
                continue
            sub = var_obj.price * spec['qty']
            total = sub + spec['shipping_fee']
            placed_time = now - timedelta(days=spec['days_ago'])
            order_obj, created_order = Order.objects.update_or_create(
                order_code=spec['code'],
                defaults={
                    'user': tourist_user,
                    'village': spec['village'],
                    'subtotal': sub,
                    'shipping_fee': spec['shipping_fee'],
                    'total_amount': total,
                    'recipient_name': tourist_user.full_name,
                    'recipient_phone': tourist_user.phone or '0987654321',
                    'shipping_address': tourist_user.address or 'Số 24 phố Nhà Thờ, Hoàn Kiếm, TP. Hà Nội',
                    'shipping_note': 'Gọi trước khi giao hàng 15 phút',
                    'shipping_method': spec['shipping_method'],
                    'payment_method': spec['payment_method'],
                    'status': spec['status'],
                    'payment_status': spec['payment_status'],
                    'tracking_code': spec['tracking_code'],
                    'placed_at': placed_time,
                    'expires_at': spec['expires_at'],
                    'shipped_at': placed_time + timedelta(days=1) if spec['status'] in (Order.OrderStatus.SHIPPED, Order.OrderStatus.COMPLETED) else None,
                    'delivered_at': placed_time + timedelta(days=3) if spec['status'] == Order.OrderStatus.COMPLETED else None,
                },
            )
            if created_order or not order_obj.items.exists():
                OrderItem.objects.create(
                    order=order_obj,
                    variant=var_obj,
                    product_name_snapshot=var_obj.product.product_name,
                    variant_name_snapshot=var_obj.variant_name,
                    sku_snapshot=var_obj.sku or '',
                    image_url_snapshot=var_obj.product.cover_image_url or '',
                    unit_price=var_obj.price,
                    quantity=spec['qty'],
                    line_total=sub,
                )
            else:
                order_obj.items.filter(product_name_snapshot='').update(
                    product_name_snapshot=var_obj.product.product_name,
                    variant_name_snapshot=var_obj.variant_name,
                    sku_snapshot=var_obj.sku or '',
                    image_url_snapshot=var_obj.product.cover_image_url or '',
                )
            if spec['paid']:
                pay_obj, _ = Payment.objects.update_or_create(
                    payment_code=f"PAY-{spec['code']}",
                    defaults={
                        'order': order_obj,
                        'payment_method': 'VNPAY',
                        'amount': total,
                        'currency': 'VND',
                        'status': Payment.PaymentRecordStatus.SUCCESS,
                        'provider_transaction_id': f"VNP{spec['code'][-4:]}99",
                        'paid_at': placed_time + timedelta(minutes=5),
                    },
                )
                if spec.get('seed_refund'):
                    vp_pol = RefundPolicy.objects.filter(
                        village=villages['van-phuc'],
                        applies_to=RefundPolicy.AppliesTo.PRODUCT,
                    ).first()
                    refund_amt = (sub * Decimal('0.90') + spec['shipping_fee']).quantize(Decimal('0.01'))
                    Refund.objects.update_or_create(
                        refund_code='RFD-DEMO-VP02',
                        defaults={
                            'payment': pay_obj,
                            'refund_policy': vp_pol,
                            'requested_by': tourist_user,
                            'amount_requested': refund_amt,
                            'reason': 'Thay đổi màu khăn lụa trước khi xưởng giao hàng.',
                            'bank_name': 'Vietcombank',
                            'bank_account_number': '0011004567890',
                            'bank_account_holder': 'NGUYEN HA TOURIST',
                            'status': Refund.RefundStatus.REQUESTED,
                        },
                    )

        # Seed demo Workshop Bookings across key statuses (CONFIRMED + QR, PENDING + 28m hold, COMPLETED for Review)
        bt_ws_sessions = list(
            WorkshopSession.objects.filter(
                workshop__slug='vuot-gom-nung-men-hoa-bien',
                status=WorkshopSession.SessionStatus.OPEN,
                start_at__gt=now + timedelta(days=2),
            ).order_by('start_at')[:2]
        )
        if len(bt_ws_sessions) >= 1:
            sess1 = bt_ws_sessions[0]
            bk_total = sess1.price_per_person * 2
            bk_obj, _ = WorkshopBooking.objects.update_or_create(
                booking_code='LC-DEMO-WS01',
                defaults={
                    'user': tourist_user,
                    'session': sess1,
                    'participant_count': 2,
                    'unit_price': sess1.price_per_person,
                    'total_amount': bk_total,
                    'status': WorkshopBooking.BookingStatus.CONFIRMED,
                    'expires_at': None,
                    'contact_name': tourist_user.full_name,
                    'contact_phone': tourist_user.phone or '0987654321',
                    'contact_email': tourist_user.email,
                },
            )
            Payment.objects.update_or_create(
                payment_code='PAY-DEMO-WS01',
                defaults={
                    'booking': bk_obj,
                    'payment_method': 'VNPAY',
                    'amount': bk_total,
                    'currency': 'VND',
                    'status': Payment.PaymentRecordStatus.SUCCESS,
                    'provider_transaction_id': 'VNPWS0199',
                    'paid_at': now - timedelta(hours=2),
                },
            )

        # PENDING unpaid workshop booking with 28-minute active hold (to test VNPay checkout -> auto CONFIRMED + QR + email)
        vp_ws_session = WorkshopSession.objects.filter(
            workshop__village=villages['van-phuc'],
            status=WorkshopSession.SessionStatus.OPEN,
            start_at__gt=now + timedelta(days=3),
        ).order_by('start_at').first()
        if vp_ws_session:
            bk_pending_total = vp_ws_session.price_per_person * 1
            WorkshopBooking.objects.update_or_create(
                booking_code='LC-DEMO-WS02',
                defaults={
                    'user': tourist_user,
                    'session': vp_ws_session,
                    'participant_count': 1,
                    'unit_price': vp_ws_session.price_per_person,
                    'total_amount': bk_pending_total,
                    'status': WorkshopBooking.BookingStatus.PENDING,
                    'expires_at': now + timedelta(minutes=28),
                    'contact_name': tourist_user.full_name,
                    'contact_phone': tourist_user.phone or '0987654321',
                    'contact_email': tourist_user.email,
                },
            )

        # COMPLETED past workshop booking (to test Workshop Review)
        tx_ws = Workshop.objects.filter(village=villages['thuy-xuan']).first()
        if tx_ws:
            past_sess, _ = WorkshopSession.objects.update_or_create(
                workshop=tx_ws,
                start_at=(now - timedelta(days=4)).replace(hour=9, minute=0, second=0, microsecond=0),
                defaults={
                    'end_at': (now - timedelta(days=4)).replace(hour=11, minute=0, second=0, microsecond=0),
                    'capacity': 10,
                    'booked_participants': 2,
                    'price_per_person': tx_ws.price_per_person,
                    'status': WorkshopSession.SessionStatus.COMPLETED,
                },
            )
            bk_done_total = tx_ws.price_per_person * 2
            bk_done, _ = WorkshopBooking.objects.update_or_create(
                booking_code='LC-DEMO-WS03',
                defaults={
                    'user': tourist_user,
                    'session': past_sess,
                    'participant_count': 2,
                    'unit_price': tx_ws.price_per_person,
                    'total_amount': bk_done_total,
                    'status': WorkshopBooking.BookingStatus.CHECKED_IN,
                    'expires_at': None,
                    'contact_name': tourist_user.full_name,
                    'contact_phone': tourist_user.phone or '0987654321',
                    'contact_email': tourist_user.email,
                },
            )
            Payment.objects.update_or_create(
                payment_code='PAY-DEMO-WS03',
                defaults={
                    'booking': bk_done,
                    'payment_method': 'VNPAY',
                    'amount': bk_done_total,
                    'currency': 'VND',
                    'status': Payment.PaymentRecordStatus.SUCCESS,
                    'provider_transaction_id': 'VNPWS0399',
                    'paid_at': now - timedelta(days=6),
                },
            )

        # Seed sample Favorites (including a Story so clicking from Profile opens the Story modal directly!)
        Favorite.objects.get_or_create(
            user=tourist_user,
            target_type=Favorite.TargetType.STORY,
            target_id=story.story_id,
        )
        Favorite.objects.get_or_create(
            user=tourist_user,
            target_type=Favorite.TargetType.VILLAGE,
            target_id=villages['bat-trang'].village_id,
        )
        if bt_var:
            Favorite.objects.get_or_create(
                user=tourist_user,
                target_type=Favorite.TargetType.PRODUCT,
                target_id=bt_var.product_id,
            )

        # Seed welcome notification for Tourist & refund review notification for Admin
        Notification.objects.get_or_create(
            user=tourist_user,
            notification_type='BOOKING_CONFIRMED',
            title='Vé Workshop LC-DEMO-WS01 đã sẵn sàng!',
            defaults={
                'message': 'Đặt chỗ trải nghiệm vuốt gốm Bát Tràng của bạn đã được xác nhận. Mở Hồ sơ → Workshop để xem mã QR Check-in.',
                'target_type': 'BOOKING',
                'target_id': WorkshopBooking.objects.filter(booking_code='LC-DEMO-WS01').values_list('booking_id', flat=True).first(),
            },
        )
        Notification.objects.get_or_create(
            user=admin_user,
            notification_type='ADMIN_REFUND_REQUEST',
            title='Yêu cầu hoàn tiền mới RFD-DEMO-VP02',
            defaults={
                'message': 'Nguyễn Hà Tourist yêu cầu hoàn tiền cho đơn ORD-DEMO-VP02 (Vietcombank · 0011004567890). Vui lòng kiểm tra và xét duyệt.',
                'target_type': 'REFUND',
                'target_id': Refund.objects.filter(refund_code='RFD-DEMO-VP02').values_list('refund_id', flat=True).first(),
            },
        )

        # Auto-expire any stale legacy unpaid bookings/orders in DB
        from apps.bookings.views import expire_unpaid_bookings
        from apps.orders.views import expire_unpaid_orders
        expired_bk = expire_unpaid_bookings()
        expired_ord = expire_unpaid_orders()
        if expired_bk or expired_ord:
            self.stdout.write(f"Cleaned up stale unpaid records: {expired_bk} bookings, {expired_ord} orders.")

        self.stdout.write(self.style.SUCCESS("All LocalCraft data seeded successfully!"))
