"""
Official VNPay Payment Gateway v2.1.0 Integration (HMAC-SHA512).
Supports both real VNPay Sandbox/Production redirect and local DEV_SIMULATOR
when VNPAY_TMN_CODE / VNPAY_HASH_SECRET are not yet configured in DEBUG mode.
"""

import hashlib
import hmac
import re
import unicodedata
import urllib.parse
import uuid
from datetime import datetime, timedelta, timezone as dt_timezone
from decimal import Decimal

from django.conf import settings


VNPAY_TZ = dt_timezone(timedelta(hours=7))  # Asia/Ho_Chi_Minh (GMT+7)

VNPAY_RESPONSE_MESSAGES = {
    '00': 'Giao dịch thành công.',
    '07': 'Trừ tiền thành công. Giao dịch bị nghi ngờ (liên quan tới lừa đảo, giao dịch bất thường).',
    '09': 'Thẻ/Tài khoản của khách hàng chưa đăng ký dịch vụ InternetBanking tại ngân hàng.',
    '10': 'Khách hàng xác thực thông tin thẻ/tài khoản không đúng quá 3 lần.',
    '11': 'Đã hết hạn chờ thanh toán. Xin quý khách vui lòng thực hiện lại giao dịch.',
    '12': 'Thẻ/Tài khoản của khách hàng bị khóa.',
    '13': 'Quý khách nhập sai mật khẩu xác thực giao dịch (OTP).',
    '24': 'Khách hàng đã hủy giao dịch thanh toán.',
    '51': 'Tài khoản của quý khách không đủ số dư để thực hiện giao dịch.',
    '65': 'Tài khoản của quý khách đã vượt quá hạn mức giao dịch trong ngày.',
    '75': 'Ngân hàng thanh toán đang bảo trì. Vui lòng thử lại sau.',
    '79': 'Quý khách nhập sai mật khẩu thanh toán quá số lần quy định.',
    '99': 'Giao dịch không thành công. Vui lòng thử lại hoặc chọn phương thức khác.',
}


def is_vnpay_configured() -> bool:
    """Return True when real VNPay Merchant credentials are configured."""
    return bool(
        getattr(settings, 'VNPAY_TMN_CODE', '').strip()
        and getattr(settings, 'VNPAY_HASH_SECRET', '').strip()
    )


def _get_signing_secret(use_dev_fallback: bool = False) -> str:
    secret = getattr(settings, 'VNPAY_HASH_SECRET', '').strip()
    if secret:
        return secret
    if use_dev_fallback and getattr(settings, 'DEBUG', False):
        return f"DEV_VNPAY_{settings.SECRET_KEY}"
    return ''


def get_vnpay_response_message(code: str) -> str:
    return VNPAY_RESPONSE_MESSAGES.get(
        str(code or ''),
        'Giao dịch không thành công. Vui lòng kiểm tra lại hoặc liên hệ hỗ trợ LocalCraft.',
    )


def get_client_ip(request) -> str:
    """Extract client IPv4 address (VNPay v2.1.0 rejects IPv6 addresses)."""
    if not request:
        return '127.0.0.1'
    x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR', '')
    ip = x_forwarded_for.split(',')[0].strip() if x_forwarded_for else request.META.get('REMOTE_ADDR', '')
    if not ip or ':' in ip:
        return '127.0.0.1'
    return ip


def sanitize_order_info(text: str) -> str:
    """Strip Vietnamese accents and special chars per VNPay v2.1.0 requirement."""
    if not text:
        return 'Thanh toan LocalCraft'
    replaced = text.replace('đ', 'd').replace('Đ', 'D')
    normalized = unicodedata.normalize('NFKD', replaced)
    ascii_text = normalized.encode('ascii', 'ignore').decode('ascii')
    cleaned = re.sub(r'[^A-Za-z0-9 \-_.:]', ' ', ascii_text)
    cleaned = re.sub(r'\s+', ' ', cleaned).strip()
    return cleaned[:240] or 'Thanh toan LocalCraft'


def build_hash_data(params: dict) -> str:
    """Sort non-empty parameters alphabetically and URL-encode with quote_plus."""
    filtered = [
        (k, str(v))
        for k, v in params.items()
        if v is not None and str(v) != '' and k not in ('vnp_SecureHash', 'vnp_SecureHashType')
    ]
    filtered.sort(key=lambda item: item[0])
    return '&'.join(f"{k}={urllib.parse.quote_plus(v)}" for k, v in filtered)


def compute_hmac_sha512(secret_key: str, data: str) -> str:
    return hmac.new(
        secret_key.encode('utf-8'),
        data.encode('utf-8'),
        hashlib.sha512,
    ).hexdigest()


def build_vnpay_payment_url(
    payment,
    request=None,
    bank_code: str = '',
    locale: str = 'vn',
    return_url: str = '',
    order_info: str = '',
) -> dict:
    """
    Generate VNPay v2.1.0 payment redirect URL.
    - When VNPAY_TMN_CODE & VNPAY_HASH_SECRET are set: returns official VNPay URL.
    - When unset in DEBUG mode: returns DEV_SIMULATOR URL on frontend /payment/vnpay-return
      so developers can test full redirect & HMAC-SHA512 return verification locally.
    """
    now_vn = datetime.now(VNPAY_TZ)
    expire_vn = now_vn + timedelta(minutes=15)

    amount_x100 = int(Decimal(payment.amount) * 100)
    resolved_return_url = (return_url or getattr(settings, 'VNPAY_RETURN_URL', '')).strip()
    if not resolved_return_url:
        resolved_return_url = 'http://localhost:5173/payment/vnpay-return'

    safe_order_info = sanitize_order_info(
        order_info or f"Thanh toan LocalCraft {payment.payment_code}"
    )
    resolved_locale = locale if locale in ('vn', 'en') else 'vn'

    if is_vnpay_configured():
        tmn_code = settings.VNPAY_TMN_CODE
        hash_secret = settings.VNPAY_HASH_SECRET
        gateway_url = getattr(
            settings,
            'VNPAY_PAYMENT_URL',
            'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
        )

        vnp_params = {
            'vnp_Version': getattr(settings, 'VNPAY_VERSION', '2.1.0'),
            'vnp_Command': 'pay',
            'vnp_TmnCode': tmn_code,
            'vnp_Amount': str(amount_x100),
            'vnp_CurrCode': getattr(settings, 'VNPAY_CURR_CODE', 'VND'),
            'vnp_TxnRef': payment.payment_code,
            'vnp_OrderInfo': safe_order_info,
            'vnp_OrderType': 'other',
            'vnp_Locale': resolved_locale,
            'vnp_ReturnUrl': resolved_return_url,
            'vnp_IpAddr': get_client_ip(request),
            'vnp_CreateDate': now_vn.strftime('%Y%m%d%H%M%S'),
            'vnp_ExpireDate': expire_vn.strftime('%Y%m%d%H%M%S'),
        }
        if bank_code:
            vnp_params['vnp_BankCode'] = bank_code.strip().upper()

        hash_data = build_hash_data(vnp_params)
        secure_hash = compute_hmac_sha512(hash_secret, hash_data)
        payment_url = f"{gateway_url}?{hash_data}&vnp_SecureHash={secure_hash}"

        return {
            'payment_url': payment_url,
            'gateway_mode': 'VNPAY_GATEWAY',
            'vnp_txn_ref': payment.payment_code,
            'expires_at': expire_vn.isoformat(),
            'configured': True,
        }

    # Dev Sandbox Simulator fallback (DEBUG mode only)
    if not getattr(settings, 'DEBUG', False):
        raise ValueError(
            'VNPay chưa được cấu hình (thiếu VNPAY_TMN_CODE hoặc VNPAY_HASH_SECRET).'
        )

    sim_query = urllib.parse.urlencode({
        'mode': 'dev-sim',
        'payment_code': payment.payment_code,
        'amount': str(int(Decimal(payment.amount))),
        'order_info': safe_order_info,
        'bank_code': (bank_code or 'NCB').strip().upper(),
    })
    separator = '&' if '?' in resolved_return_url else '?'
    simulator_url = f"{resolved_return_url}{separator}{sim_query}"

    return {
        'payment_url': simulator_url,
        'gateway_mode': 'DEV_SIMULATOR',
        'vnp_txn_ref': payment.payment_code,
        'expires_at': expire_vn.isoformat(),
        'configured': False,
    }


def build_simulated_return_params(
    payment,
    response_code: str = '00',
    bank_code: str = 'NCB',
    order_info: str = '',
) -> dict:
    """
    Build signed VNPay-format callback query params for local DEV_SIMULATOR testing.
    Uses real HMAC-SHA512 so the exact /vnpay/return/ verification path is exercised.
    """
    now_vn = datetime.now(VNPAY_TZ)
    amount_x100 = int(Decimal(payment.amount) * 100)
    txn_no = str(int(uuid.uuid4().int % 90000000) + 10000000)
    bank_tran_no = f"VNP{now_vn.strftime('%Y%m%d')}{txn_no[:6]}"

    params = {
        'vnp_Amount': str(amount_x100),
        'vnp_BankCode': (bank_code or 'NCB').strip().upper(),
        'vnp_BankTranNo': bank_tran_no,
        'vnp_CardType': 'ATM',
        'vnp_OrderInfo': sanitize_order_info(
            order_info or f"Thanh toan LocalCraft {payment.payment_code}"
        ),
        'vnp_PayDate': now_vn.strftime('%Y%m%d%H%M%S'),
        'vnp_ResponseCode': str(response_code),
        'vnp_TmnCode': getattr(settings, 'VNPAY_TMN_CODE', '').strip() or 'LOCALCRAFT_DEV',
        'vnp_TransactionNo': txn_no,
        'vnp_TransactionStatus': '00' if str(response_code) == '00' else '02',
        'vnp_TxnRef': payment.payment_code,
        'vnp_sim': '1',
    }
    secret = _get_signing_secret(use_dev_fallback=True)
    hash_data = build_hash_data(params)
    params['vnp_SecureHash'] = compute_hmac_sha512(secret, hash_data)
    return params


def verify_vnpay_signature(query_params: dict) -> bool:
    """Verify incoming VNPay v2.1.0 HMAC-SHA512 signature using constant-time compare."""
    received_hash = str(query_params.get('vnp_SecureHash') or '').strip()
    if not received_hash:
        return False

    is_sim = str(query_params.get('vnp_sim') or '') == '1'
    if is_sim and (not getattr(settings, 'DEBUG', False) or is_vnpay_configured()):
        # Reject simulated flag in production or when real VNPay keys are active
        return False

    secret = _get_signing_secret(use_dev_fallback=is_sim)
    if not secret:
        return False

    # Only include VNPay parameters (`vnp_*`) in checksum calculation
    vnp_only = {k: v for k, v in query_params.items() if k.startswith('vnp_')}
    hash_data = build_hash_data(vnp_only)
    expected_hash = compute_hmac_sha512(secret, hash_data)
    return hmac.compare_digest(expected_hash.lower(), received_hash.lower())
