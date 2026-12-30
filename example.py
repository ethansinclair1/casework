def order_total(price: int, quantity: int, discount: int) -> int:
    subtotal = price * quantity
    return subtotal - subtotal * discount // 100

def add_item(item: str, basket=[]):
    basket.append(item)
    return basket

def slug(title: str) -> str:
    return "-".join(title.lower().split())
