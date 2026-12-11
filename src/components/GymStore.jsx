import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2, Clock3, Edit3, Loader2, Package, Plus, QrCode,
  Search, Settings, ShoppingBag, Trash2, XCircle,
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
  active: true,
};

export function GymStorePage({ token, user, onNotify }) {
  const canManage = ['owner', 'trainer', 'superadmin'].includes(user?.role);
  const canConfigureUpi = ['owner', 'superadmin'].includes(user?.role);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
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
  const pendingOrdersCount = useMemo(() => orders.filter((o) => o.status === 'pending').length, [orders]);

  const openBuyModal = (product) => {
    setBuyProduct(product);
    setOrderQty(1);
    setPaymentMethod(storePayment?.upiId || storePayment?.upiNumber ? 'upi' : 'desk');
    setOrderUtr('');
    setOrderNote('');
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
      active: Boolean(product.active),
    });
    setProductModalOpen(true);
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
      <div className="panel store-hero-panel">
        <div className="store-hero-row">
          <div>
            <span className="upi-badge">
              <ShoppingBag size={13} />
              GYM NUTRITION &amp; GEAR
            </span>
            <h2 className="store-hero-title">GYM STORE</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Protein powders, creatine, pre-workout &amp; essentials — order directly via UPI or at the desk.
            </p>
          </div>
          <div className="store-hero-actions">
            {canConfigureUpi && (
              <button
                type="button"
                className="btn-outline"
                onClick={() => setUpiModalOpen(true)}
              >
                <QrCode size={15} /> Store UPI Settings
              </button>
            )}
            {canManage && (
              <button type="button" className="btn-primary" onClick={openAddProduct}>
                <Plus size={15} /> Add Product
              </button>
            )}
          </div>
        </div>

        <div className="store-kpi-strip">
          <div className="store-kpi-pill">
            <Package size={15} />
            <span><b>{products.length}</b> Total Items</span>
          </div>
          <div className="store-kpi-pill">
            <CheckCircle2 size={15} />
            <span><b>{inStockCount}</b> In Stock</span>
          </div>
          <div className="store-kpi-pill">
            <Clock3 size={15} />
            <span><b>{pendingOrdersCount}</b> Pending Orders</span>
          </div>
          {(storePayment?.upiId || storePayment?.upiNumber) && (
            <div className="store-kpi-pill store-kpi-upi">
              <QrCode size={15} />
              <span>UPI Ready: <b>{storePayment.upiId || storePayment.upiNumber}</b></span>
            </div>
          )}
        </div>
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
            <Clock3 size={14} /> {canManage ? 'All Orders' : 'My Orders'} ({orders.length})
          </button>
        </div>

        {viewTab === 'catalog' && (
          <div className="search-box store-search-box">
            <Search size={16} />
            <input
              placeholder="Search protein, creatine, brand…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}
      </div>

      {viewTab === 'catalog' && (
        <>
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
                  ? 'Add protein powder, creatine, pre-workout, or gym accessories for members & trainers to purchase.'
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
                const outOfStock = !product.active || Number(product.stock) <= 0;
                return (
                  <div key={product._id} className={`panel store-product-card ${outOfStock ? 'is-muted' : ''}`}>
                    <div className="store-card-top">
                      <span className="status-pill neutral">{product.category}</span>
                      {product.sizeLabel && <span className="store-size-chip">{product.sizeLabel}</span>}
                      {!product.active && <span className="status-pill danger">Hidden</span>}
                    </div>

                    <h3 className="store-product-name">{product.name}</h3>
                    {product.description && (
                      <p className="store-product-desc">{product.description}</p>
                    )}

                    <div className="store-card-meta">
                      <div className="store-price">₹{Number(product.price).toLocaleString('en-IN')}</div>
                      <span className={`status-pill ${Number(product.stock) > 0 ? 'success' : 'danger'}`}>
                        {Number(product.stock) > 0 ? `${product.stock} in stock` : 'Out of stock'}
                      </span>
                    </div>

                    <div className="store-card-actions">
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={busy || outOfStock}
                        onClick={() => openBuyModal(product)}
                        style={{ flex: 1 }}
                      >
                        <ShoppingBag size={14} /> {outOfStock ? 'Unavailable' : 'Buy Now'}
                      </button>
                      {canManage && (
                        <>
                          <button
                            type="button"
                            className="btn-outline"
                            aria-label={`Edit ${product.name}`}
                            onClick={() => openEditProduct(product)}
                          >
                            <Edit3 size={14} />
                          </button>
                          <button
                            type="button"
                            className="btn-outline"
                            aria-label={`Delete ${product.name}`}
                            onClick={() => handleDeleteProduct(product)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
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

      {buyProduct && (
        <Modal
          title={`Order ${buyProduct.name}`}
          close={() => setBuyProduct(null)}
        >
          <form className="form-grid" onSubmit={handlePlaceOrder}>
            <div className="field wide store-checkout-summary">
              <div>
                <strong>{buyProduct.name}</strong>
                {buyProduct.sizeLabel && <small className="muted" style={{ display: 'block' }}>{buyProduct.sizeLabel}</small>}
              </div>
              <div style={{ textAlign: 'right' }}>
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
              <button type="submit" className="btn-primary" disabled={busy}>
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
