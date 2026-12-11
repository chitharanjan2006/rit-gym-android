import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, ExternalLink, QrCode, Smartphone } from 'lucide-react';

export function buildUpiUri({ upiId = '', upiNumber = '', payeeName = 'RIT Gym', amount = null, transactionNote = 'Gym Payment' }) {
  const cleanId = String(upiId || '').trim();
  const digits = String(upiNumber || '').replace(/\D/g, '');
  const pa = cleanId || (digits.length >= 10 ? `${digits.slice(-10)}@upi` : '');
  if (!pa) return '';

  const params = new URLSearchParams();
  params.set('pa', pa);
  params.set('pn', String(payeeName || 'RIT Gym').trim() || 'RIT Gym');
  if (amount !== null && amount !== undefined && amount !== '' && Number.isFinite(Number(amount)) && Number(amount) > 0) {
    params.set('am', Number(amount).toFixed(2));
  }
  params.set('cu', 'INR');
  if (transactionNote) {
    params.set('tn', String(transactionNote).trim().slice(0, 60));
  }
  return `upi://pay?${params.toString()}`;
}

export default function UpiPaymentBox({
  upiId = '',
  upiNumber = '',
  payeeName = '',
  amount = null,
  instructions = '',
  transactionNote = 'Gym Payment',
  title = 'Pay via UPI',
  accentBadge = 'LIVE UPI QR',
}) {
  const [qrUrl, setQrUrl] = useState('');
  const [copiedField, setCopiedField] = useState('');

  const cleanUpiId = String(upiId || '').trim();
  const cleanNumber = String(upiNumber || '').trim();
  const hasAnyUpi = Boolean(cleanUpiId || cleanNumber);

  const upiUri = useMemo(
    () => buildUpiUri({ upiId: cleanUpiId, upiNumber: cleanNumber, payeeName, amount, transactionNote }),
    [cleanUpiId, cleanNumber, payeeName, amount, transactionNote]
  );

  useEffect(() => {
    let cancelled = false;
    if (!upiUri) {
      setQrUrl('');
      return () => {
        cancelled = true;
      };
    }
    QRCode.toDataURL(upiUri, {
      width: 220,
      margin: 2,
      color: { dark: '#09090b', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [upiUri]);

  const copyValue = async (key, val) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedField(key);
      setTimeout(() => setCopiedField((prev) => (prev === key ? '' : prev)), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  if (!hasAnyUpi) {
    return (
      <div className="upi-payment-box upi-payment-empty">
        <div className="upi-payment-head">
          <span className="upi-badge">
            <QrCode size={13} />
            {accentBadge}
          </span>
          <strong>{title}</strong>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          {instructions || 'UPI payment details have not been configured yet. You can still submit a request or contact the administrator.'}
        </p>
      </div>
    );
  }

  return (
    <div className="upi-payment-box">
      <div className="upi-payment-head">
        <div>
          <span className="upi-badge">
            <QrCode size={13} />
            {accentBadge}
          </span>
          <h4 className="upi-payment-title">{title}</h4>
        </div>
        {amount !== null && amount !== undefined && Number(amount) > 0 && (
          <div className="upi-amount-chip">
            ₹{Number(amount).toLocaleString('en-IN')}
          </div>
        )}
      </div>

      <div className="upi-payment-body">
        {qrUrl && (
          <div className="upi-qr-frame">
            <img src={qrUrl} alt="UPI Payment QR Code" className="upi-qr-img" />
            <span className="upi-qr-caption">Scan with GPay / PhonePe / Paytm</span>
          </div>
        )}

        <div className="upi-details-col">
          {payeeName && (
            <div className="upi-detail-row">
              <span className="muted small">Payee Name</span>
              <strong>{payeeName}</strong>
            </div>
          )}

          {cleanUpiId && (
            <div className="upi-detail-row">
              <span className="muted small">UPI ID</span>
              <div className="upi-copy-line">
                <code className="upi-code">{cleanUpiId}</code>
                <button
                  type="button"
                  className="btn-outline upi-copy-btn"
                  onClick={() => copyValue('upiId', cleanUpiId)}
                >
                  {copiedField === 'upiId' ? <Check size={13} /> : <Copy size={13} />}
                  {copiedField === 'upiId' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}

          {cleanNumber && (
            <div className="upi-detail-row">
              <span className="muted small">UPI / GPay / PhonePe Number</span>
              <div className="upi-copy-line">
                <code className="upi-code">{cleanNumber}</code>
                <button
                  type="button"
                  className="btn-outline upi-copy-btn"
                  onClick={() => copyValue('upiNumber', cleanNumber)}
                >
                  {copiedField === 'upiNumber' ? <Check size={13} /> : <Copy size={13} />}
                  {copiedField === 'upiNumber' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}

          {instructions && (
            <p className="muted small" style={{ margin: '4px 0 0' }}>
              {instructions}
            </p>
          )}

          {upiUri && (
            <a
              href={upiUri}
              className="btn-primary upi-app-launch-btn"
              style={{ textDecoration: 'none' }}
            >
              <Smartphone size={15} />
              Pay via UPI App
              <ExternalLink size={13} />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
