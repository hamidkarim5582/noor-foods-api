from pathlib import Path
from typing import Annotated, Any

from fastapi import FastAPI, Query, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

from . import crud
from .dependencies import ProductDep, SessionDep
from .models import (
    Category,
    CategoryCreate,
    CheckoutCreate,
    CheckoutRead,
    City,
    OrderCreate,
    OrderRead,
    ProductCreate,
    ProductRead,
    ProductUpdate,
)

# The website lives in this repo's frontend/ folder.
FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend"

app = FastAPI(
    title="Noor Foods API",
    description="Products, orders and stock for Noor Foods.",
)

# Lets the pages work when opened from a file or another local dev server.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def read_root() -> dict[str, str]:
    return {
        "app": "Noor Foods API",
        "docs": "/docs",
        "store": "/store/",
    }


@app.get("/store", include_in_schema=False)
def store_redirect() -> RedirectResponse:
    return RedirectResponse("/store/")


@app.get("/categories")
def list_categories(session: SessionDep) -> list[Category]:
    return crud.list_categories(session)


@app.post("/categories", status_code=status.HTTP_201_CREATED)
def create_category(payload: CategoryCreate, session: SessionDep) -> Category:
    return crud.create_category(session, payload)


@app.get("/cities")
def list_cities(session: SessionDep) -> list[City]:
    return crud.list_cities(session)


@app.post("/checkout", status_code=status.HTTP_201_CREATED)
def checkout(payload: CheckoutCreate, session: SessionDep) -> CheckoutRead:
    """Place one order for everything in a shopper's cart."""
    return crud.checkout(session, payload)


@app.get("/orders")
def list_orders(
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> list[OrderRead]:
    return crud.list_orders(session, limit=limit)


@app.post("/orders", status_code=status.HTTP_201_CREATED)
def create_order(payload: OrderCreate, session: SessionDep) -> OrderRead:
    return crud.create_order(session, payload)


@app.get("/products", response_model=list[ProductRead])
def list_products(
    session: SessionDep,
    category_id: int | None = None,
    search: str | None = None,
    in_stock: bool | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Any:
    return crud.list_products(
        session,
        category_id=category_id,
        search=search,
        in_stock=in_stock,
        limit=limit,
        offset=offset,
    )


@app.get("/products/{product_id}", response_model=ProductRead)
def get_product(product: ProductDep) -> Any:
    return product


@app.post(
    "/products",
    response_model=ProductRead,
    status_code=status.HTTP_201_CREATED,
)
def create_product(payload: ProductCreate, session: SessionDep) -> Any:
    return crud.create_product(session, payload)


@app.patch("/products/{product_id}", response_model=ProductRead)
def update_product(
    product: ProductDep, payload: ProductUpdate, session: SessionDep
) -> Any:
    return crud.update_product(session, product, payload)


@app.delete("/products/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_product(product: ProductDep, session: SessionDep) -> Response:
    crud.delete_product(session, product)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# Serve the website at /store/ (index.html is the home page; categories.html,
# products.html and orders.html manage the records).
# Mounted last so it never shadows the API routes above.
if FRONTEND_DIR.is_dir():
    app.mount(
        "/store", StaticFiles(directory=FRONTEND_DIR, html=True), name="store"
    )
