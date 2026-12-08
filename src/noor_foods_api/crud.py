from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, select

from .models import (
    Category,
    CategoryCreate,
    CheckoutCreate,
    CheckoutRead,
    City,
    Customer,
    Order,
    OrderCreate,
    OrderItem,
    OrderRead,
    Product,
    ProductCreate,
    ProductUpdate,
    ReceiptLine,
    utc_now,
)


def list_cities(session: Session) -> list[City]:
    return list(session.exec(select(City).order_by(col(City.name))).all())


def list_categories(session: Session) -> list[Category]:
    statement = select(Category).order_by(col(Category.category_id))
    return list(session.exec(statement).all())


def create_category(session: Session, payload: CategoryCreate) -> Category:
    category = Category.model_validate(payload)
    session.add(category)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A category with that name already exists",
        ) from None
    session.refresh(category)
    return category


def list_products(
    session: Session,
    *,
    category_id: int | None = None,
    search: str | None = None,
    in_stock: bool | None = None,
    limit: int = 20,
    offset: int = 0,
) -> list[Product]:
    statement = select(Product)

    if category_id is not None:
        statement = statement.where(Product.category_id == category_id)
    if search is not None:
        statement = statement.where(col(Product.name).ilike(f"%{search}%"))
    if in_stock is True:
        statement = statement.where(Product.stock_quantity > 0)
    if in_stock is False:
        statement = statement.where(Product.stock_quantity == 0)

    statement = (
        statement.order_by(col(Product.product_id)).offset(offset).limit(limit)
    )
    return list(session.exec(statement).all())


def get_product(session: Session, product_id: int) -> Product | None:
    return session.get(Product, product_id)


def create_product(session: Session, payload: ProductCreate) -> Product:
    product = Product.model_validate(payload)
    session.add(product)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="SKU must be unique; category and supplier must exist",
        ) from None
    session.refresh(product)
    return product


def update_product(
    session: Session, product: Product, payload: ProductUpdate
) -> Product:
    product.sqlmodel_update(payload.model_dump(exclude_unset=True))
    session.add(product)
    session.commit()
    session.refresh(product)
    return product


def delete_product(session: Session, product: Product) -> None:
    session.delete(product)
    session.commit()


def list_orders(session: Session, *, limit: int = 50) -> list[OrderRead]:
    statement = (
        select(Order, Customer.full_name)
        .join(Customer, col(Customer.customer_id) == col(Order.customer_id))
        .order_by(col(Order.order_id).desc())
        .limit(limit)
    )
    return [
        OrderRead(
            order_id=order.order_id or 0,
            customer_id=order.customer_id,
            customer_name=name,
            status=order.status,
            ordered_at=order.ordered_at,
        )
        for order, name in session.exec(statement).all()
    ]


def create_order(session: Session, payload: OrderCreate) -> OrderRead:
    customer = session.get(Customer, payload.customer_id)
    if customer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found"
        )

    # Lock the product row so two orders can't oversell the same stock.
    product = session.exec(
        select(Product)
        .where(Product.product_id == payload.product_id)
        .with_for_update()
    ).first()
    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Product not found"
        )
    if product.is_discontinued:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="That product is no longer sold",
        )
    if product.stock_quantity < payload.quantity:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only {product.stock_quantity} left in stock",
        )

    order = Order(customer_id=customer.customer_id or 0)
    session.add(order)
    session.flush()  # assigns order.order_id

    session.add(
        OrderItem(
            order_id=order.order_id,
            product_id=payload.product_id,
            quantity=payload.quantity,
            unit_price=product.unit_price,
        )
    )
    product.stock_quantity -= payload.quantity
    session.add(product)
    session.commit()
    session.refresh(order)

    return OrderRead(
        order_id=order.order_id or 0,
        customer_id=order.customer_id,
        customer_name=customer.full_name,
        status=order.status,
        ordered_at=order.ordered_at,
    )


def _find_or_register_customer(
    session: Session, payload: CheckoutCreate
) -> Customer:
    info = payload.customer
    customer = session.exec(
        select(Customer).where(col(Customer.email).ilike(info.email))
    ).first()
    if customer is not None:
        if not customer.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This customer account is not active",
            )
        return customer

    if session.get(City, info.city_id) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="City not found"
        )
    customer = Customer(
        full_name=info.full_name,
        email=info.email,
        phone=info.phone or None,
        city_id=info.city_id,
        signed_up_at=utc_now(),
    )
    session.add(customer)
    session.flush()  # assigns customer.customer_id
    return customer


def checkout(session: Session, payload: CheckoutCreate) -> CheckoutRead:
    """Turn a shopper's cart into one order with one line per product."""
    # Merge repeated products so each becomes a single order line.
    wanted: dict[int, int] = {}
    for line in payload.items:
        wanted[line.product_id] = wanted.get(line.product_id, 0) + line.quantity

    customer = _find_or_register_customer(session, payload)

    # Lock every product row (in id order, to avoid deadlocks) so two
    # checkouts can't oversell the same stock.
    products = {
        p.product_id: p
        for p in session.exec(
            select(Product)
            .where(col(Product.product_id).in_(wanted))
            .order_by(col(Product.product_id))
            .with_for_update()
        ).all()
    }

    problems = []
    for product_id, quantity in wanted.items():
        product = products.get(product_id)
        if product is None:
            problems.append(f"Product {product_id} not found")
        elif product.is_discontinued:
            problems.append(f"{product.name} is no longer sold")
        elif product.stock_quantity < quantity:
            problems.append(
                f"Only {product.stock_quantity} left of {product.name}"
            )
    if problems:
        session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="; ".join(problems)
        )

    order = Order(customer_id=customer.customer_id or 0)
    session.add(order)
    session.flush()  # assigns order.order_id

    receipt = []
    for product_id, quantity in wanted.items():
        product = products[product_id]
        session.add(
            OrderItem(
                order_id=order.order_id,
                product_id=product_id,
                quantity=quantity,
                unit_price=product.unit_price,
            )
        )
        product.stock_quantity -= quantity
        session.add(product)
        receipt.append(
            ReceiptLine(
                product_id=product_id,
                name=product.name,
                quantity=quantity,
                unit_price=product.unit_price,
                line_total=product.unit_price * quantity,
            )
        )

    session.commit()
    session.refresh(order)

    return CheckoutRead(
        order_id=order.order_id or 0,
        customer_name=customer.full_name,
        status=order.status,
        ordered_at=order.ordered_at,
        items=receipt,
        total=sum((line.line_total for line in receipt), Decimal("0")),
    )
