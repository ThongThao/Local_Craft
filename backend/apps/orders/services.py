"""
Order cancellation & inventory rollback services operating on the normalized Order model.
"""
from django.core.exceptions import ValidationError
from django.db import transaction
from apps.products.models import Inventory
from .models import Order


def _restore_order_inventory(order: Order) -> None:
    for item in order.items.select_related('variant').all():
        if not item.variant_id:
            continue
        inv, _ = Inventory.objects.select_for_update().get_or_create(
            variant_id=item.variant_id,
            defaults={'quantity': 0, 'reserved_quantity': 0},
        )
        inv.quantity = inv.quantity + item.quantity
        inv.save(update_fields=['quantity', 'updated_at'])


def cancel_order_with_rollback(order: Order, user=None) -> Order:
    with transaction.atomic():
        locked = Order.objects.select_for_update().get(pk=order.pk)
        if locked.status == Order.OrderStatus.CANCELLED:
            raise ValidationError("Đơn hàng này đã bị hủy trước đó.")
        if locked.status in (Order.OrderStatus.SHIPPED, Order.OrderStatus.COMPLETED):
            raise ValidationError(f"Không thể hủy đơn hàng đang ở trạng thái {locked.status}.")
        _restore_order_inventory(locked)
        locked.status = Order.OrderStatus.CANCELLED
        locked.save(update_fields=['status', 'updated_at'])
        return locked


# Backward-compatible aliases for legacy VendorOrder service callers/tests
cancel_parent_order = cancel_order_with_rollback
cancel_vendor_order = cancel_order_with_rollback
