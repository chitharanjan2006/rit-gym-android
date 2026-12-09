import jwt from 'jsonwebtoken';
import User from './models/User.js';

export function auth(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/, '');
    if (!token) return res.status(401).json({ message: 'Please sign in' });
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ message: 'Session expired. Please sign in again.' });
  }
}

export function allow(...roles) {
  return (req, res, next) => {
    if (req.user?.role === 'superadmin' || roles.includes(req.user?.role)) {
      return next();
    }
    return res.status(403).json({ message: 'You do not have permission for this action' });
  };
}

export function requireSuperAdmin(req, res, next) {
  if (req.user?.role === 'superadmin') return next();
  return res.status(403).json({ message: 'Super Admin clearance required' });
}

export async function rejectIfSuspended(req, res, next) {
  try {
    const u = await User.findById(req.user?.id).select('suspended role').lean();
    if (!u) return res.status(401).json({ message: 'Account not found' });
    if (u.suspended && u.role !== 'superadmin') {
      return res.status(403).json({ message: 'Your account has been suspended by Super Admin.' });
    }
    next();
  } catch {
    next();
  }
}
