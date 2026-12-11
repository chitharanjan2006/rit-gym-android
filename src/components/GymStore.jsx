import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera, CheckCircle2, Clock3, Edit3, ImagePlus, Loader2, Package, Plus, QrCode,
  Search, Settings, ShoppingBag, Trash2, X, XCircle,
} from 'lucide-react';
import { apiRequest } from '../api';
import { fmtDate } from '../utils';
import { Modal, PanelHeader } from './Shared';
import UpiPaymentBox from './UpiPaymentBox.jsx';

const STORE_CATEGORIES = ['All', 'Protein', 'Pre-Workout', 'Creatine & Amino', 'Vitamins', 'Accessories'];
const PRODUCT_CATEGORIES = STORE_CATEGORIES.slice(1);

const ORDER_STATUS_META = {
  pending: { label: 'Pending', tone: 'warning' },
  confirmed: { label: 'Confirmed', tone: 'neutral' },
  delivered: { label: 'Delivered', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
};

const EMPTY_PRODUCT_FORM = {
  name: '',
  category: 'Protein',
  sizeLabel: '',
  price: '',
  stock: '10',
  description: '',
  imageUrl: '',
  active: true,
};

/**
 * Resizes and compresses a selected product image into a lightweight JPEG data URI
 * so photos persist across deploys and render quickly on mobile networks.
 */
function compressProductPhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file || !String(file.type || '').startsWith('image/')) {
      reject(new Error('Please choose an image file (JPG, PNG, or WebP).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected photo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Selected file is not a valid image.'));
      img.onload = () => {
        const maxSide = 760;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round((img.width || maxSide) * scale));
        const h = Math.max(1, Math.round((img.height || maxSide) * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', 0.8);
        if (compressed.length > 620000) {
          resolve(canvas.toDataURL('image/jpeg', 0.6));
          return;
        }
        resolve(compressed);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function GymStorePage({ token, user, onNotify }) {
  const isOwnerSide = user?.role === 'owner' || user?.role === 'superadmin';
  const canBuy = user?.role === 'client' || user?.role === 'trainer';
  const canManage = ['owner', 'trainer', 'superadmin'].includes(user?.role);
  const canConfigureUpi = isOwnerSide;

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState('');
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [storePayment, setStorePayment] = useState({});

  const [viewTab, setViewTab] = useState('catalog');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [search, setSearch] = useState('');

  // Buy flow modal
  const [buyProduct, setBuyProduct] = useState(null);
  const [orderQty, setOrderQty] = useState(1);
  const [paymentMethod, setPaymentMethod] = useState('upi');
  const [orderUtr, setOrderUtr] = useState('');
  const [orderNote, setOrderNote] = useState('');

  // Add/Edit product modal
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState('');
  const [productForm, setProductForm] = useState(EMPTY_PRODUCT_FORM);
  const fileInputRef = useRef(null);

  // Store UPI config modal
  const [upiModalOpen, setUpiModalOpen] = useState(false);
  const [upiForm, setUpiForm] = useState({ upiId: '', upiNumber: '', payeeName: '', instructions: '' });

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest('/store/catalog', token);
      setProducts(Array.isArray(data.products) ? data.products : []);
      setOrders(Array.isArray(data.orders) ? data.orders : []);
      setStorePayment(data.storePayment || {});
      setUpiForm({
        upiId: data.storePayment?.ownUpiId || '',
        upiNumber: data.storePayment?.ownUpiNumber || '',
        payeeName: data.storePayment?.ownPayeeName || '',
        instructions: data.storePayment?.instructions || '',
      });
    } catch (err) {
      setError(err.message || 'Could not load Gym Store');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catOk = categoryFilter === 'All' || p.category === categoryFilter;
      const qOk = !q || `${p.name} ${p.category} ${p.sizeLabel || ''} ${p.description || ''}`.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [products, categoryFilter, search]);

  const inStockCount = useMemo(() => products.filter((p) => p.active && Number(p.stock) > 0).length, [products]);
  const hasStoreUpi = Boolean(storePayment?.upiId || storePayment?.upiNumber);

  const openBuyModal = (product) => {
    if (!canBuy) return;
    setBuyProduct(product);
    setOrderQty(1);
    setPaymentMethod(hasStoreUpi ? 'upi' : 'desk');
    setOrderUtr('');
    setOrderNote('');
  };

  const handleAdjustStock = async (product, delta) => {
    const nextStock = Math.max(0, Number(product.stock || 0) + delta);
    if (nextStock === Number(product.stock || 0)) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/store/products/${product._id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ stock: nextStock }),
      });
      if (res.product) {
        setProducts((prev) => prev.map((p) => (p._id === product._id ? res.product : p)));
      }
      onNotify?.(`${product.name} stock updated to ${nextStock}`);
    } catch (err) {
      onNotify?.(err.message || 'Could not update stock');
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    if (!buyProduct) return;
    setBusy(true);
    try {
      const res = await apiRequest('/store/orders', token, {
        method: 'POST',
        body: JSON.stringify({
          productId: buyProduct._id,
          quantity: orderQty,
          paymentMethod,
          transactionId: orderUtr.trim(),
          note: orderNote.trim(),
        }),
      });
      if (res.product) {
        setProducts((prev) => prev.map((p) => (p._id === res.product._id ? res.product : p)));
      }
      if (res.order) {
        setOrders((prev) => [res.order, ...prev]);
      }
      onNotify?.(`Order placed for ${buyProduct.name} x${orderQty}`);
      setBuyProduct(null);
      setViewTab('orders');
    } catch (err) {
      onNotify?.(err.message || 'Could not place order');
    } finally {
      setBusy(false);
    }
  };

  const openAddProduct = () => {
    setEditingProductId('');
    setProductForm(EMPTY_PRODUCT_FORM);
    setProductModalOpen(true);
  };

  const openEditProduct = (product) => {
    setEditingProductId(product._id);
    setProductForm({
      name: product.name || '',
      category: product.category || 'Protein',
      sizeLabel: product.sizeLabel || '',
      price: String(product.price ?? ''),
      stock: String(product.stock ?? 0),
      description: product.description || '',
      imageUrl: product.imageUrl || '',
      active: Boolean(product.active),
    });
    setProductModalOpen(true);
  };

  const handlePhotoFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    try {
      const dataUrl = await compressProductPhoto(file);
      setProductForm((prev) => ({ ...prev, imageUrl: dataUrl }));
      onNotify?.('Product photo ready');
    } catch (err) {
      onNotify?.(err.message || 'Could not process photo');
    } finally {
      setPhotoBusy(false);
      e.target.value = '';
    }
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        name: productForm.name.trim(),
        category: productForm.category,
        sizeLabel: productForm.sizeLabel.trim(),
        price: Number(productForm.price),
        stock: Number(productForm.stock || 0),
        description: productForm.description.trim(),
        imageUrl: productForm.imageUrl.trim(),
        active: Boolean(productForm.active),
      };

      if (editingProductId) {
        const res = await apiRequest(`/store/products/${editingProductId}`, token, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setProducts((prev) => prev.map((p) => (p._id === editingProductId ? res.product : p)));
        onNotify?.('Product updated');
      } else {
        const res = await apiRequest('/store/products', token, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setProducts((prev) => [res.product, ...prev]);
        onNotify?.(`${res.product.name} added to Gym Store`);
      }
      setProductModalOpen(false);
    } catch (err) {
      onNotify?.(err.message || 'Could not save product');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProduct = async (product) => {
    if (!window.confirm(`Delete "${product.name}" from Gym Store?`)) return;
    setBusy(true);
    try {
      await apiRequest(`/store/products/${product._id}`, token, { method: 'DELETE' });
      setProducts((prev) => prev.filter((p) => p._id !== product._id));
      onNotify?.('Product removed');
    } catch (err) {
      onNotify?.(err.message || 'Could not delete product');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateOrderStatus = async (orderId, nextStatus) => {
    setBusy(true);
    try {
      const res = await apiRequest(`/store/orders/${orderId}/status`, token, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.order) {
        setOrders((prev) => prev.map((o) => (o._id === orderId ? res.order : o)));
      }
      if (res.product) {
        setProducts((prev) => prev.map((p) => (p._id === res.product._id ? res.product : p)));
      }
      onNotify?.(`Order marked as ${nextStatus}`);
    } catch (err) {
      onNotify?.(err.message || 'Could not update order');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStoreUpi = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/store/payment-settings', token, {
        method: 'PATCH',
        body: JSON.stringify(upiForm),
      });
      setStorePayment(res.storePayment || {});
      onNotify?.('Gym Store UPI details updated');
      setUpiModalOpen(false);
    } catch (err) {
      onNotify?.(err.message || 'Could not update Store UPI details');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="loading-bar">
        <Loader2 size={16} className="spin" /> Loading Gym Store…
      </div>
    );
  }

  return (
    <div className="store-page">
      {/* Slim airy store header without heavy stacked stat boxes */}
      <div className="store-top-header">
        <div className="store-title-block">
          <h2 className="store-hero-title">GYM STORE</h2>
          <p className="store-subtitle">
            {inStockCount} in stock
            {isOwnerSide
              ? ' · Add products, manage stock & fulfil orders'
              : hasStoreUpi
                ? ` · UPI: ${storePayment.upiId || storePayment.upiNumber}`
                : ' · Order nutrition & gear'}
          </p>
        </div>

        {(canConfigureUpi || canManage) && (
          <div className="store-hero-actions">
            {canConfigureUpi && (
              <button
                type="button"
                className="btn-outline"
                onClick={() => setUpiModalOpen(true)}
              >
                <QrCode size={15} /> Store UPI
              </button>
            )}
            {canManage && (
              <button type="button" className="btn-primary" onClick={openAddProduct}>
                <Plus size={15} /> Add Product
              </button>
            )}
          </div>
        )}
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="store-controls-bar">
        <div className="store-view-tabs">
          <button
            type="button"
            className={`store-tab-btn ${viewTab === 'catalog' ? 'active' : ''}`}
            onClick={() => setViewTab('catalog')}
          >
            <ShoppingBag size={14} /> Products ({filteredProducts.length})
          </button>
          <button
            type="button"
            className={`store-tab-btn ${viewTab === 'orders' ? 'active' : ''}`}
            onClick={() => setViewTab('orders')}
          >
            <Clock3 size={14} /> {canManage ? 'Orders' : 'My Orders'} ({orders.length})
          </button>
        </div>

        {viewTab === 'catalog' && (
          <div className="search-box store-search-box">
            <Search size={16} />
            <input
              placeholder="Search protein, creatine…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}
      </div>

      {viewTab === 'catalog' && (
        <>
          {/* Single-line horizontally scrollable categories to keep top area open */}
          <div className="store-category-row">
            {STORE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`store-cat-pill ${categoryFilter === cat ? 'active' : ''}`}
                onClick={() => setCategoryFilter(cat)}
              >
                {cat}
              </button>
            ))}
          </div>

          {filteredProducts.length === 0 ? (
            <div className="panel empty-panel">
              <ShoppingBag size={30} style={{ opacity: 0.5, marginBottom: 8 }} />
              <h4>No Gym Products Listed Yet</h4>
              <p className="muted">
                {canManage
                  ? 'Add whey protein powder, creatine, pre-workout, or accessories with product photos.'
                  : 'Check back soon — your gym trainer or owner has not added products yet.'}
              </p>
              {canManage && (
                <button type="button" className="btn-primary" onClick={openAddProduct} style={{ marginTop: 10 }}>
                  <Plus size={15} /> Add First Product
                </button>
              )}
            </div>
          ) : (
            <div className="store-product-grid">
              {filteredProducts.map((product) => {
                const stock = Number(product.stock || 0);
                const outOfStock = !product.active || stock <= 0;
                return (
                  <article
                    key={product._id}
                    className={`panel store-product-card ${outOfStock ? 'is-muted' : ''}`}
                  >
                    <div
                      className={`store-product-media${canBuy ? '' : ' is-static'}`}
                      onClick={() => canBuy && !outOfStock && openBuyModal(product)}
                      role={canBuy && !outOfStock ? 'button' : undefined}
                      tabIndex={canBuy && !outOfStock ? 0 : undefined}
                      onKeyDown={(e) => {
                        if (canBuy && !outOfStock && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          openBuyModal(product);
                        }
                      }}
                    >
                      {product.imageUrl ? (
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          loading="lazy"
                          className="store-product-photo"
                        />
                      ) : (
                        <div className="store-photo-placeholder">
                          <Package size={30} />
                          <span>{product.category}</span>
                        </div>
                      )}
                      <span className="store-media-cat">{product.category}</span>
                      {!product.active && <span className="store-media-flag">Hidden</span>}
                    </div>

                    <div className="store-card-body">
                      <div className="store-card-title-row">
                        <h3 className="store-product-name">{product.name}</h3>
                        {product.sizeLabel && <span className="store-size-chip">{product.sizeLabel}</span>}
                      </div>

                      {product.description && (
                        <p className="store-product-desc">{product.description}</p>
                      )}

                      <div className="store-card-footer">
                        <div className="store-price-group">
                          <div className="store-price">₹{Number(product.price).toLocaleString('en-IN')}</div>
                          <span className={`store-stock-note ${stock > 0 ? 'in-stock' : 'out-stock'}`}>
                            {stock > 0 ? `${stock} in stock` : 'Out of stock'}
                          </span>
                        </div>

                        <div className="store-card-actions">
                          {canBuy && (
                            <button
                              type="button"
                              className="btn-primary store-buy-btn"
                              disabled={busy || outOfStock}
                              onClick={() => openBuyModal(product)}
                            >
                              {outOfStock ? 'Sold Out' : 'Buy'}
                            </button>
                          )}
                          {isOwnerSide && (
                            <div className="store-stock-controls" aria-label={`Adjust stock for ${product.name}`}>
                              <button
                                type="button"
                                className="btn-outline store-icon-btn"
                                disabled={busy || stock <= 0}
                                aria-label={`Decrease stock for ${product.name}`}
                                onClick={() => handleAdjustStock(product, -1)}
                              >
                                -
                              </button>
                              <button
                                type="button"
                                className="btn-outline store-icon-btn"
                                disabled={busy}
                                aria-label={`Increase stock for ${product.name}`}
                                onClick={() => handleAdjustStock(product, 1)}
                              >
                                +
                              </button>
                            </div>
                          )}
                          {canManage && (
                            <>
                              <button
                                type="button"
                                className="btn-outline store-icon-btn"
                                aria-label={`Edit ${product.name}`}
                                onClick={() => openEditProduct(product)}
                              >
                                <Edit3 size={14} />
                              </button>
                              <button
                                type="button"
                                className="btn-outline store-icon-btn"
                                aria-label={`Delete ${product.name}`}
                                onClick={() => handleDeleteProduct(product)}
                              >
                                <Trash2 size={14} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {viewTab === 'orders' && (
        <div className="panel">
          <PanelHeader
            title={canManage ? 'All Store Orders' : 'My Store Orders'}
            subtitle={canManage ? 'Verify UPI UTR numbers & update fulfilment status' : 'Track your supplement and gear orders'}
          />
          {orders.length === 0 ? (
            <p className="muted">No orders placed yet.</p>
          ) : (
            <div className="store-orders-list">
              {orders.map((order) => {
                const st = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.pending;
                return (
                  <div key={order._id} className="store-order-row">
                    <div className="store-order-info">
                      <div className="store-order-head">
                        <b>{order.productName}</b>
                        {order.sizeLabel && <span className="store-size-chip">{order.sizeLabel}</span>}
                        <span className={`status-pill ${st.tone}`}>{st.label}</span>
                      </div>
                      <div className="store-order-sub">
                        <span>Qty: <b>{order.quantity}</b></span>
                        <span>Total: <b>₹{Number(order.totalAmount).toLocaleString('en-IN')}</b></span>
                        <span>Pay: <b>{order.paymentMethod === 'desk' ? 'Gym Desk' : 'UPI'}</b></span>
                        {order.transactionId && <span>UTR: <code>{order.transactionId}</code></span>}
                      </div>
                      <div className="store-order-sub muted small">
                        {canManage && <span>Buyer: <b>{order.buyerName}</b> ({order.buyerRole})</span>}
                        <span>Ordered: {fmtDate(order.createdAt)}</span>
                        {order.note && <span>Note: {order.note}</span>}
                      </div>
                    </div>

                    {canManage && (
                      <div className="store-order-actions">
                        {order.status === 'pending' && (
                          <button
                            type="button"
                            className="btn-outline"
                            disabled={busy}
                            onClick={() => handleUpdateOrderStatus(order._id, 'confirmed')}
                          >
                            <CheckCircle2 size={14} /> Confirm
                          </button>
                        )}
                        {(order.status === 'pending' || order.status === 'confirmed') && (
                          <button
                            type="button"
                            className="btn-primary"
                            disabled={busy}
                            onClick={() => handleUpdateOrderStatus(order._id, 'delivered')}
                          >
                            <Package size={14} /> Deliver
                          </button>
                        )}
                        {order.status !== 'cancelled' && order.status !== 'delivered' && (
                          <button
                            type="button"
                            className="btn-outline"
                            disabled={busy}
                            onClick={() => handleUpdateOrderStatus(order._id, 'cancelled')}
                          >
                            <XCircle size={14} /> Cancel
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {buyProduct && canBuy && (
        <Modal
          title={`Order ${buyProduct.name}`}
          close={() => setBuyProduct(null)}
        >
          <form className="form-grid" onSubmit={handlePlaceOrder}>
            {buyProduct.imageUrl && (
              <div className="field wide store-modal-banner">
                <img src={buyProduct.imageUrl} alt={buyProduct.name} className="store-modal-photo" />
              </div>
            )}

            <div className="field wide store-checkout-summary">
              <div>
                <strong>{buyProduct.name}</strong>
                {buyProduct.sizeLabel && <small className="muted" style={{ display: 'block' }}>{buyProduct.sizeLabel}</small>}
                {buyProduct.description && <small className="muted" style={{ display: 'block', marginTop: 4 }}>{buyProduct.description}</small>}
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div className="store-price">₹{(Number(buyProduct.price) * orderQty).toLocaleString('en-IN')}</div>
                <small className="muted">₹{buyProduct.price} × {orderQty}</small>
              </div>
            </div>

            <label className="field">
              <span>Quantity (Max {buyProduct.stock})</span>
              <div className="store-qty-stepper">
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => setOrderQty((q) => Math.max(1, q - 1))}
                >
                  -
                </button>
                <b>{orderQty}</b>
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => setOrderQty((q) => Math.min(Number(buyProduct.stock || 1), q + 1))}
                >
                  +
                </button>
              </div>
            </label>

            <label className="field">
              <span>Payment Method</span>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
              >
                <option value="upi">UPI Payment (QR / App)</option>
                <option value="desk">Pay Cash / Card at Gym Desk</option>
              </select>
            </label>

            {paymentMethod === 'upi' && (
              <div className="field wide">
                <UpiPaymentBox
                  upiId={storePayment?.upiId || ''}
                  upiNumber={storePayment?.upiNumber || ''}
                  payeeName={storePayment?.payeeName || 'RIT Gym Store'}
                  amount={Number(buyProduct.price) * orderQty}
                  instructions={storePayment?.instructions || ''}
                  transactionNote={`${buyProduct.name} x${orderQty}`}
                  title="Scan or Open UPI App to Pay"
                  accentBadge="STORE UPI"
                />
              </div>
            )}

            {paymentMethod === 'upi' && (
              <label className="field wide">
                <span>UPI Transaction ID / UTR *</span>
                <input
                  value={orderUtr}
                  onChange={(e) => setOrderUtr(e.target.value)}
                  required
                  minLength={4}
                  placeholder="Enter UPI Ref / 12-digit UTR after payment"
                />
              </label>
            )}

            <label className="field wide">
              <span>Flavor / Pickup Note (optional)</span>
              <input
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder="e.g. Chocolate flavor, pickup at evening session"
              />
            </label>

            <div className="form-actions">
              <button type="button" className="btn-outline" onClick={() => setBuyProduct(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                <CheckCircle2 size={15} /> {busy ? 'Placing…' : `Place Order · ₹${(Number(buyProduct.price) * orderQty).toLocaleString('en-IN')}`}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {productModalOpen && (
        <Modal
          title={editingProductId ? 'Edit Gym Product' : 'Add Gym Product'}
          close={() => setProductModalOpen(false)}
        >
          <form className="form-grid" onSubmit={handleSaveProduct}>
            <div className="field wide">
              <span>Product Photo (optional)</span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handlePhotoFileChange}
              />

              <div className="store-upload-box">
                {productForm.imageUrl ? (
                  <div className="store-upload-preview-wrap">
                    <img
                      src={productForm.imageUrl}
                      alt="Product preview"
                      className="store-upload-preview"
                    />
                    <div className="store-upload-actions">
                      <button
                        type="button"
                        className="btn-outline"
                        disabled={photoBusy}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Camera size={14} /> {photoBusy ? 'Processing…' : 'Change Photo'}
                      </button>
                      <button
                        type="button"
                        className="btn-outline"
                        onClick={() => setProductForm((p) => ({ ...p, imageUrl: '' }))}
                      >
                        <X size={14} /> Remove
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="store-upload-trigger"
                    disabled={photoBusy}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <ImagePlus size={22} />
                    <b>{photoBusy ? 'Compressing photo…' : 'Tap to Upload Product Photo'}</b>
                    <small className="muted">Supports phone gallery / camera JPG, PNG, WebP (auto-compressed)</small>
                  </button>
                )}
              </div>
            </div>

            <label className="field wide">
              <span>Product Name *</span>
              <input
                value={productForm.name}
                onChange={(e) => setProductForm((p) => ({ ...p, name: e.target.value }))}
                required
                placeholder="e.g. Gold Standard Whey Protein Powder"
              />
            </label>

            <label className="field">
              <span>Category</span>
              <select
                value={productForm.category}
                onChange={(e) => setProductForm((p) => ({ ...p, category: e.target.value }))}
              >
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Pack Size / Weight</span>
              <input
                value={productForm.sizeLabel}
                onChange={(e) => setProductForm((p) => ({ ...p, sizeLabel: e.target.value }))}
                placeholder="e.g. 2 kg / 66 Servings"
              />
            </label>

            <label className="field">
              <span>Price (₹) *</span>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={productForm.price}
                onChange={(e) => setProductForm((p) => ({ ...p, price: e.target.value }))}
                placeholder="e.g. 2499"
              />
            </label>

            <label className="field">
              <span>Stock Units *</span>
              <input
                type="number"
                min={0}
                required
                value={productForm.stock}
                onChange={(e) => setProductForm((p) => ({ ...p, stock: e.target.value }))}
              />
            </label>

            <label className="field wide">
              <span>Description (optional)</span>
              <textarea
                rows={2}
                value={productForm.description}
                onChange={(e) => setProductForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="e.g. 24g protein per scoop, rich double chocolate flavor"
              />
            </label>

            <label className="field wide" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <input
                type="checkbox"
                checked={Boolean(productForm.active)}
                onChange={(e) => setProductForm((p) => ({ ...p, active: e.target.checked }))}
                style={{ width: 'auto' }}
              />
              <span>Visible to members &amp; available for order</span>
            </label>

            <div className="form-actions">
              <button type="button" className="btn-outline" onClick={() => setProductModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy || photoBusy}>
                <CheckCircle2 size={15} /> {busy ? 'Saving…' : editingProductId ? 'Save Changes' : 'Add Product'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {upiModalOpen && canConfigureUpi && (
        <Modal
          title="Gym Store UPI Payment Settings"
          close={() => setUpiModalOpen(false)}
        >
          <form className="form-grid" onSubmit={handleSaveStoreUpi}>
            <div className="field wide">
              <p className="muted small" style={{ margin: 0 }}>
                Configure dedicated UPI details for Gym Store orders. If left blank, the Super Admin UPI details are used automatically when configured.
              </p>
            </div>
            <label className="field wide">
              <span>Store Payee Name</span>
              <input
                value={upiForm.payeeName}
                onChange={(e) => setUpiForm((p) => ({ ...p, payeeName: e.target.value }))}
                placeholder="e.g. RIT Gym Nutrition Desk"
              />
            </label>
            <label className="field">
              <span>Store UPI ID</span>
              <input
                value={upiForm.upiId}
                onChange={(e) => setUpiForm((p) => ({ ...p, upiId: e.target.value }))}
                placeholder="e.g. ritgymstore@okicici"
              />
            </label>
            <label className="field">
              <span>Store UPI / GPay / PhonePe Number</span>
              <input
                value={upiForm.upiNumber}
                onChange={(e) => setUpiForm((p) => ({ ...p, upiNumber: e.target.value }))}
                placeholder="e.g. 9876543210"
              />
            </label>
            <label className="field wide">
              <span>Checkout Instructions</span>
              <input
                value={upiForm.instructions}
                onChange={(e) => setUpiForm((p) => ({ ...p, instructions: e.target.value }))}
                placeholder="e.g. Pay via UPI and collect supplements from the front counter"
              />
            </label>
            <div className="form-actions">
              <button type="button" className="btn-outline" onClick={() => setUpiModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                <Settings size={15} /> {busy ? 'Saving…' : 'Save Store UPI'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
