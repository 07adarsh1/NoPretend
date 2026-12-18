import React from 'react';
import products from '../data/products.json';

export function ProductCatalog() {
  return (
    <div>
      <h2>Product Inventory</h2>
      <ul>
        {products.map((product) => (
          <li key={product.id}>
            {product.name} — ${product.price} ({product.stock} in stock)
          </li>
        ))}
      </ul>
    </div>
  );
}
