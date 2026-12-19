<div align="center">

# 🏺 LocalCraft

**Nền tảng số kết nối Du khách với Làng nghề Truyền thống & Nghệ nhân Việt Nam**  
*Khám phá di sản thủ công • Mua sắm sản phẩm tinh tuyển • Đặt chỗ Workshop trải nghiệm • AI Recommendation & AI Chatbot RAG*

[![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-5-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Django](https://img.shields.io/badge/Django-5-092E20?style=flat-square&logo=django&logoColor=white)](https://www.djangoproject.com/)
[![DRF](https://img.shields.io/badge/DRF-REST%20API-A30000?style=flat-square)](https://www.django-rest-framework.org/)
[![MySQL](https://img.shields.io/badge/MySQL-8.0-4479A1?style=flat-square&logo=mysql&logoColor=white)](https://www.mysql.com/)
[![Redis](https://img.shields.io/badge/Redis-Cache%20%26%20OTP-DC382D?style=flat-square&logo=redis&logoColor=white)](https://redis.io/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com/)

</div>

---

## ✨ Tổng quan dự án

**LocalCraft** là nền tảng thương mại điện tử và du lịch trải nghiệm văn hóa dành riêng cho hệ sinh thái làng nghề thủ công Việt Nam (Bát Tràng, Vạn Phúc, Thủy Xuân, Đông Hồ, Thanh Hà, Kim Bồng, Non Nước, Tương Bình Hiệp, Định Yên, Tân Châu...).

Hệ thống giải quyết đồng thời bài toán **bảo tồn & quảng bá di sản**, **giao dịch đa làng nghề minh bạch**, và **cá nhân hóa trải nghiệm du khách** thông qua 2 phân hệ trí tuệ nhân tạo cốt lõi:
- **AI Recommendation (`hybrid-ml-v3`)**: Đề xuất cá nhân hóa kết hợp *SentenceTransformer Multilingual Semantic Embedding (384-dim)* + *TF-IDF Cosine* + *TruncatedSVD & Item-Based CF* cùng trọng số thích nghi theo hành vi.
- **AI Chatbot (Hybrid RAG + Backend Tools)**: Hỏi đáp tiếng Việt tự nhiên kết hợp *Qdrant Vector Search*, *Groq LLM API* và *Read-Only Backend Tools* tra cứu trực tiếp đơn hàng/booking có xác thực.

---

## 🧭 Tính năng chính theo vai trò

| Vai trò | Chức năng trọng tâm |
| :--- | :--- |
| **Tourist (Du khách)** | Đăng ký & xác thực OTP Email (Redis) • Onboarding sở thích • Khám phá bản đồ 3 miền, làng nghề, nghệ nhân, câu chuyện di sản • Giỏ hàng & Checkout tự tách đơn theo từng làng nghề (**VNPay HMAC-SHA512** / **COD**) • Đặt chỗ Workshop & nhận vé điện tử • Hủy đơn & theo dõi hoàn tiền (2 luồng `PENDING` / `CONFIRMED`) • Đánh giá xác thực sau khi hoàn thành • Đề xuất AI cá nhân hóa & Chatbot AI hỗ trợ 24/7. |
| **Craft Village (Làng nghề)** | Đăng ký mở hồ sơ làng nghề • Quản lý Nghệ nhân, Sản phẩm (biến thể & tồn kho), Câu chuyện di sản, Workshop & Lịch buổi học (`WorkshopSession`) • Xử lý đơn hàng (`PENDING → CONFIRMED → SHIPPED → COMPLETED`) & duyệt yêu cầu hủy (`CANCEL_REQUESTED`) • Điểm danh Workshop (`CHECKED_IN` / tự động chốt `NO_SHOW` khi kết thúc buổi học) • Gửi yêu cầu **Tất toán doanh thu (`VillageSettlement`)** trên đơn/workshop hoàn thành. |
| **Admin (Quản trị viên)** | Phê duyệt hồ sơ Làng nghề & kiểm duyệt nội dung (`APPROVED`/`REJECTED`) • Quản lý hoàn tiền (`Refund` kèm VietQR & ảnh chứng từ bắt buộc) • Duyệt & tất toán doanh thu cho Làng nghề (`(VNPay + COD hoàn thành) − 10% phí nền tảng`) • Quản lý **Kho tri thức AI Chatbot** (Upload PDF/DOCX/TXT/MD, chunking, lập chỉ mục Qdrant, Playground kiểm thử) • Báo cáo doanh thu hợp nhất (`Revenue Service`) & giám sát giao dịch. |

---

## 🛠️ Công nghệ sử dụng (Tech Stack)

| Tầng hệ thống | Công nghệ |
| :--- | :--- |
| **Frontend** | React 18, TypeScript, Vite, Responsive CSS (Desktop / Tablet / Mobile) |
| **Backend** | Python 3.10+, Django, Django REST Framework (DRF), SimpleJWT |
| **Database & Cache** | MySQL 8.0 (40 bảng chuẩn hóa), Redis (Cache, OTP, Rate-limit) |
| **AI Recommendation** | `sentence-transformers` (`paraphrase-multilingual-MiniLM-L12-v2`), `scikit-learn` (`TfidfVectorizer`, `TruncatedSVD`, `cosine_similarity`), `SciPy`, `NumPy` |
| **AI Chatbot (RAG)** | Qdrant Vector Database, MiniLM Multilingual Embeddings, Groq LLM API, Intent Router + Read-Only Tools |
| **Tích hợp & Triển khai** | VNPay Sandbox (HMAC-SHA512), Cloudinary (Media), VietQR, SMTP Email, Docker & Docker Compose (Coolify/Traefik ready) |

---

## 📂 Cấu trúc dự án

```text
localcraft/
├── frontend/                     # React + Vite + TypeScript SPA
│   ├── src/                      # Components, Pages (Tourist, Village, Admin), Services, Styles
│   ├── Dockerfile                # Multi-stage Nginx production image (port 80)
│   └── package.json
├── backend/                      # Django + DRF Backend
│   ├── config/                   # Settings (base / development / production), URLs, WSGI/ASGI
│   ├── apps/                     # Modular domain apps:
│   │   ├── accounts/             # Auth, JWT, OTP Email, Roles
│   │   ├── villages/             # CraftVillage, Village Portal, Details
│   │   ├── artisans/             # ArtisanProfile
│   │   ├── products/             # Category, Product, Variants, Inventory
│   │   ├── workshops/            # Workshop, WorkshopSession
│   │   ├── bookings/             # WorkshopBooking, Check-in, Auto NO_SHOW
│   │   ├── orders/               # Cart, Multi-village Order splitting, Cancellation
│   │   ├── payments/             # VNPay, COD, Refund, Revenue Service (Single Source of Truth)
│   │   ├── reviews/              # Verified Reviews & Village Replies
│   │   ├── moderation/           # Admin Dashboard, Reports, VillageSettlements
│   │   ├── recommendations/      # Hybrid ML v3 Engine + Experimental Evaluation Framework
│   │   └── chatbot/              # Hybrid RAG + Qdrant + Groq + Knowledge Base Management
│   ├── requirements/             # base.txt, development.txt, production.txt
│   ├── Dockerfile                # Gunicorn + PyTorch CPU-only production image (port 8000)
│   └── manage.py
├── docs/                         # Tài liệu kiến trúc & kết quả thực nghiệm
│   └── recommendation_evaluation/# Báo cáo CSV, JSON và biểu đồ đánh giá Precision@5
├── docker-compose.yml            # Orchestration: Frontend, Backend, Redis
├── .env.example                  # Mẫu biến môi trường
└── README.md
```

---

## 🚀 Hướng dẫn cài đặt & khởi chạy

### Cách 1: Chạy môi trường phát triển (Local Development)

#### 1. Cấu hình biến môi trường & MySQL
```bash
cp .env.example .env
```
Tạo database trong MySQL 8.0:
```sql
CREATE DATABASE IF NOT EXISTS localcraft_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```

#### 2. Khởi chạy Backend (Django)
```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1        # Linux/macOS: source .venv/bin/activate
pip install -r requirements/development.txt
python manage.py migrate
python manage.py runserver
```
> Backend API chạy tại: `http://localhost:8000`

#### 3. Khởi chạy Frontend (React + Vite)
```powershell
cd frontend
npm install
npm run dev
```
> Frontend chạy tại: `http://localhost:5173`

### Cách 2: Triển khai bằng Docker Compose
```bash
docker compose up -d --build
```
- **Frontend (Nginx):** expose cổng `80` (sẵn sàng định tuyến qua Traefik / Coolify).
- **Backend (Gunicorn):** expose nội bộ cổng `8000` trong Docker network.
- **Redis:** kết nối nội bộ qua `REDIS_URL=redis://redis:6379/1`.

---

## 📊 Đánh giá thực nghiệm AI Recommendation

Hệ thống tích hợp sẵn framework đánh giá **Zero-Leakage** so sánh **AI Recommendation (`hybrid-ml-v3`)** với **Popularity-Based Baseline** theo chỉ số **Precision@5** (tách biệt *Handmade Products* và *Craft Workshops*, không ghi đè dữ liệu production):

```powershell
cd backend
python manage.py run_recommendation_experiment --mode both --item-type both --seed 42 --num-users 24 --output-dir "..\docs\recommendation_evaluation"
```

| Chế độ dữ liệu | Loại mục | Users | AI Precision@5 | Popularity Precision@5 | Cải thiện tương đối | Catalog Coverage@5 (AI vs Pop) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **Real DB (Read-Only)** | Products | 8 | `0.1000` | `0.1250` | `-20.00%` | 57.58% vs 21.21% |
| **Real DB (Read-Only)** | Workshops | 3 | `0.2000` | `0.0000` | `N/A` (Pop = 0) | 52.94% vs 41.18% |
| **Controlled Synthetic (`seed=42`)** | Products | 24 | `0.1083` | `0.0500` | **`+116.67%`** | 91.49% vs 19.15% |
| **Controlled Synthetic (`seed=42`)** | Workshops | 24 | `0.1583` | `0.0667` | **`+137.50%`** | 100.00% vs 34.48% |

- Biểu đồ so sánh: [`docs/recommendation_evaluation/precision_at_5_comparison.png`](docs/recommendation_evaluation/precision_at_5_comparison.png)
- Bảng tổng hợp & chi tiết CSV: [`docs/recommendation_evaluation/summary_comparison.csv`](docs/recommendation_evaluation/summary_comparison.csv)
- JSON API (Admin-only, Read-only): `GET /api/v1/recommendations/evaluation/compare/`

---

## 🔑 Tài khoản mẫu (Development Seed)

Sau khi nạp dữ liệu mẫu (`python manage.py seed_data`):

| Vai trò | Email | Mật khẩu |
| :--- | :--- | :--- |
| **Admin** | `admin@localcraft.vn` | `Admin@123456` |
| **Craft Village (Bát Tràng)** | `manager.bat-trang@localcraft.vn` | `Manager@123456` |
| **Tourist** | `tourist@localcraft.vn` | `Tourist@123456` |

---

## 📄 Tài liệu tham khảo trong kho mã nguồn

- [`docs/architecture.md`](docs/architecture.md) — Kiến trúc tổng thể hệ thống
- [`docs/api-conventions.md`](docs/api-conventions.md) — Quy chuẩn thiết kế RESTful API
- [`docs/recommendation_evaluation/`](docs/recommendation_evaluation/) — Dữ liệu thực nghiệm, CSV & biểu đồ AI Recommendation
