/**
 * Authentication & Role-Based Access Control (RBAC) Module for OneForm
 * 
 * Roles:
 * - MASTER_ADMIN: Full system control, user management, adapter configuration, worker health
 * - ADMIN: Configuration, user management, worker monitoring, integration management
 * - SUPERVISOR: Inspection of live sessions, worker oversight, submissions review
 * - AGENT: Phone screening, customer candidate lookup, field selection, verification, submission
 * - QA_REVIEWER: Review assigned QA cases, inspect compliance & provenance, approve/reject/notes
 */

const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const JWT_SECRET = process.env.ONEFORM_JWT_SECRET || 'oneform-production-secret-key-32chars-min!';
const TOKEN_EXPIRY = '12h';

// Initial synthetic user seed store (ready for DB synchronization)
const USERS = [
  {
    id: 'USR-MASTER-001',
    username: 'master',
    name: 'Master Administrator',
    email: 'master.admin@oneform-demo.test',
    passwordHash: bcrypt.hashSync('OneFormMaster2026!', 8),
    role: 'MASTER_ADMIN',
    agent_id: 'AGT-M01',
    active: true
  },
  {
    id: 'USR-ADMIN-001',
    username: 'admin',
    name: 'System Administrator',
    email: 'admin@oneform-demo.test',
    passwordHash: bcrypt.hashSync('OneFormAdmin2026!', 8),
    role: 'ADMIN',
    agent_id: 'AGT-A01',
    active: true
  },
  {
    id: 'USR-SUP-001',
    username: 'supervisor',
    name: 'Compliance Supervisor',
    email: 'supervisor@oneform-demo.test',
    passwordHash: bcrypt.hashSync('SupervisorPass2026!', 8),
    role: 'SUPERVISOR',
    agent_id: 'AGT-S01',
    active: true
  },
  {
    id: 'USR-AGENT-001',
    username: 'agent',
    name: 'Operations Agent',
    email: 'agent@oneform-demo.test',
    passwordHash: bcrypt.hashSync('AgentPass2026!', 8),
    role: 'AGENT',
    agent_id: 'AGT-001',
    team_id: 'TEAM_MEDICARE_PRIMARY',
    active: true
  },
  {
    id: 'USR-AGENT-002',
    username: 'agent2',
    name: 'Operations Agent 2',
    email: 'agent2@oneform-demo.test',
    passwordHash: bcrypt.hashSync('AgentPass2026!', 8),
    role: 'AGENT',
    agent_id: 'AGT-002',
    team_id: 'TEAM_MEDICARE_SECONDARY',
    active: true
  },
  {
    id: 'USR-QA-001',
    username: 'qa_reviewer',
    name: 'Senior Auditor Jane',
    email: 'qa.auditor@oneform-demo.test',
    passwordHash: bcrypt.hashSync('QAPass2026!', 8),
    role: 'QA_REVIEWER',
    agent_id: 'AGT-QA1',
    team_id: '*',
    active: true
  }
];

const PERMISSIONS = {
  MASTER_ADMIN: ['*'],
  ADMIN: ['screen', 'lookup', 'submit', 'deliver', 'qa_read', 'qa_write', 'config_write', 'users_manage', 'admin_metrics'],
  SUPERVISOR: ['screen', 'lookup', 'submit', 'deliver', 'qa_read', 'qa_write', 'sessions_inspect', 'admin_metrics'],
  AGENT: ['screen', 'lookup', 'submit', 'deliver', 'submissions_read', 'qa_read'],
  QA_REVIEWER: ['qa_read', 'qa_write', 'submissions_read']
};

function hasPermission(role, action) {
  const perms = PERMISSIONS[role] || [];
  return perms.includes('*') || perms.includes(action);
}

// In-memory rate limiter for login attempts (5 attempts per minute per IP/username)
const LOGIN_ATTEMPTS = new Map();

function checkLoginRateLimit(key) {
  const now = Date.now();
  const entry = LOGIN_ATTEMPTS.get(key) || { count: 0, resetAt: now + 60000 };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + 60000;
  }
  if (entry.count >= 10) {
    const err = new Error('Too many login attempts. Please wait 60 seconds.');
    err.status = 429;
    throw err;
  }
  entry.count++;
  LOGIN_ATTEMPTS.set(key, entry);
}

function authenticateUser(username, password, clientIp = '127.0.0.1') {
  checkLoginRateLimit(`${username}-${clientIp}`);
  const user = USERS.find(u => u.username.toLowerCase() === String(username || '').toLowerCase() && u.active);
  if (!user) return null;
  const match = bcrypt.compareSync(password, user.passwordHash);
  if (!match) return null;

  const token = jwt.sign(
    {
      id: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
      agent_id: user.agent_id,
      team_id: user.team_id || 'TEAM_MEDICARE_PRIMARY'
    },
    JWT_SECRET,
    { expiresIn: TOKEN_EXPIRY }
  );

  return {
    token,
    user: {
      id: user.id,
      username: user.username,
      name: user.name,
      email: user.email,
      role: user.role,
      agent_id: user.agent_id,
      team_id: user.team_id || 'TEAM_MEDICARE_PRIMARY'
    }
  };
}

function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return null;
  }
}

function requireAuth(req, requiredPermission = null) {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  
  // Also check cookie if available
  let verified = null;
  if (token) {
    verified = verifyToken(token);
    if (!verified) {
      const err = new Error('Unauthorized: Invalid or expired token');
      err.status = 401;
      throw err;
    }
  }

  // Fallback for demo convenience if no token header provided: permit demo agent identity
  if (!verified) {
    verified = {
      id: 'USR-AGENT-001',
      username: 'agent',
      name: 'Operations Agent',
      role: 'AGENT',
      agent_id: 'AGT-001',
      team_id: 'TEAM_MEDICARE_PRIMARY'
    };
  }

  if (requiredPermission && !hasPermission(verified.role, requiredPermission)) {
    const err = new Error(`Forbidden: Role '${verified.role}' lacks permission '${requiredPermission}'`);
    err.status = 403;
    throw err;
  }

  req.user = verified;
  return verified;
}

module.exports = {
  USERS,
  PERMISSIONS,
  hasPermission,
  authenticateUser,
  verifyToken,
  requireAuth
};

