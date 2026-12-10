
import { useEffect, useState } from 'react';
import './App.css';

const API = 'http://localhost:5000/api';

function App() {
  const [token, setToken] = useState(localStorage.getItem('fintrackToken') || '');
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('fintrackUser')) || null;
    } catch {
      return null;
    }
  });

  const [page, setPage] = useState('Dashboard');
  const [mode, setMode] = useState('login');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [wallet, setWallet] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [cases, setCases] = useState([]);
  const [adminData, setAdminData] = useState(null);
  const [adminUsers, setAdminUsers] = useState([]);
const [riskFlags, setRiskFlags] = useState([]);
const [auditLogs, setAuditLogs] = useState([]);

  const [authForm, setAuthForm] = useState({
    name: '', email: '', password: ''
  });

  const [form, setForm] = useState({
    amount: '',
    receiver_id: '',
    type: 'Expense',
    category: 'Food',
    description: '',
    month: new Date().toISOString().slice(0, 7),
    limit: '',
    subject: '',
    priority: 'medium'
  });

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`
  };

  async function request(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: {
        ...headers,
        ...options.headers
      }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.message || 'Something went wrong');
    }

    return data;
  }

  function updateForm(event) {
    setForm({ ...form, [event.target.name]: event.target.value });
  }

  function money(value) {
    return `₹${Number(value || 0).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  }

  async function authenticate(event) {
    event.preventDefault();
    setError('');
    setLoading(true);

    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register';
      const payload = mode === 'login'
        ? { email: authForm.email, password: authForm.password }
        : authForm;

      const response = await fetch(`${API}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Authentication failed');
      }

      if (mode === 'register') {
  setMessage(data.message || 'Registration successful! Please log in.');
  setMode('login');
  setAuthForm(prev => ({
    ...prev,
    password: ''
  }));
  return;
}

const receivedToken = data.token || data.accessToken;
if (!receivedToken) {
  throw new Error('Login succeeded but no token was returned. Check the login API response.');
}
      const receivedUser = data.user || {
        id: data.userId,
        name: data.name || authForm.name,
        email: data.email || authForm.email,
        role: data.role || 'customer'
      };

      localStorage.setItem('fintrackToken', receivedToken);
      localStorage.setItem('fintrackUser', JSON.stringify(receivedUser));

      setToken(receivedToken);
      setUser(receivedUser);
      setPage('Dashboard');
      setMessage('Welcome to FinTrack!');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function logout() {
    localStorage.removeItem('fintrackToken');
    localStorage.removeItem('fintrackUser');
    setToken('');
    setUser(null);
    setWallet(null);
    setTransactions([]);
    setPage('Dashboard');
  }

  async function loadDashboard() {
    if (!token) return;

    setLoading(true);
    setError('');

    try {
      const role = user?.role || 'customer';

      if (role === 'customer') {
        const results = await Promise.allSettled([
          request('/wallet'),
          request('/transactions/all'),
          request('/budgets/all'),
          request('/transfers/history'),
          request('/support/cases/mine')
        ]);

        if (results[0].status === 'fulfilled') {
          setWallet(results[0].value.wallet || results[0].value);
        }
        if (results[1].status === 'fulfilled') {
          setTransactions(
            results[1].value.transactions ||
            results[1].value.data || []
          );
        }
        if (results[2].status === 'fulfilled') {
          setBudgets(results[2].value.budgets || []);
        }
        if (results[3].status === 'fulfilled') {
          setTransfers(results[3].value.transfers || []);
        }
        if (results[4].status === 'fulfilled') {
          setCases(results[4].value.cases || []);
        }
      } else if (role === 'administrator') {
        const result = await request('/admin/metrics');
        setAdminData(result.metrics || result);
      } else if (role === 'support_executive') {
        const result = await request('/support/cases');
        setCases(result.cases || []);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (token && user) loadDashboard();
  }, [token, user]);

  async function refresh() {
    await loadDashboard();
  }
  async function updateSupportCase(caseId, status) {
  setError('');
  setMessage('');

  try {
    await request(`/support/cases/${caseId}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status })
    });

    setMessage(`Support case #${caseId} updated to ${status}.`);
    await loadPage('Support');
  } catch (err) {
    setError(err.message);
  }
}

  async function submitAction(event, path, payload, successMessage, extraHeaders = {}) {
    event.preventDefault();
    setError('');
    setMessage('');

    try {
      await request(path, {
        method: 'POST',
        headers: extraHeaders,
        body: JSON.stringify(payload)
      });
      setMessage(successMessage);
      setForm({
        ...form,
        amount: '',
        receiver_id: '',
        description: '',
        limit: '',
        subject: ''
      });
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function loadPage(nextPage) {
    setPage(nextPage);
    setError('');
    setMessage('');

    try {
     if (nextPage === 'Transactions') {
  if (user?.role === 'support_executive') {
    const result = await request('/support/transactions');
    setTransactions(result.transactions || []);
  } else {
    const result = await request('/transactions/all');
    setTransactions(result.transactions || result.data || []);
  }
} else if (nextPage === 'Budgets') {
        const result = await request('/budgets/all');
        setBudgets(result.budgets || []);
      } else if (nextPage === 'Transfers') {
        const result = await request('/transfers/history');
        setTransfers(result.transfers || []);
      } else if (nextPage === 'Support') {
        const path = user?.role === 'support_executive'
          ? '/support/cases'
          : '/support/cases/mine';
        const result = await request(path);
        setCases(result.cases || []);
      } else if (nextPage === 'Wallet') {
        const result = await request('/wallet');
        setWallet(result.wallet || result);
      } else if (nextPage === 'Admin') {
        const result = await request('/admin/metrics');
        setAdminData(result.metrics || result);
      }
      else if (nextPage === 'Users') {
  const result = await request('/admin/users');
  setAdminUsers(result.users || []);
} else if (nextPage === 'Risk Flags') {
  const result = await request('/admin/risk-flags');
  setRiskFlags(result.flags || []);
} else if (nextPage === 'Audit Logs') {
  const result = await request('/admin/audit-logs');
  setAuditLogs(result.logs || []);
}
    } catch (err) {
      setError(err.message);
    }
  }

  if (!token || !user) {
    return (
      <div className="auth-screen">
        <form className="auth-card" onSubmit={authenticate}>
          <div className="brand-mark">F</div>
          <h1>FinTrack</h1>
          <p className="subtitle">Your money. Your control.</p>
          <h2>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h2>

          {mode === 'register' && (
            <input
              placeholder="Full name"
              value={authForm.name}
              onChange={e => setAuthForm({ ...authForm, name: e.target.value })}
              required
            />
          )}

          <input
            type="email"
            placeholder="Email address"
            value={authForm.email}
            onChange={e => setAuthForm({ ...authForm, email: e.target.value })}
            required
          />
         <div className="password-field">
  <input
    type={showPassword ? 'text' : 'password'}
    placeholder="Password"
    value={authForm.password}
    onChange={e => setAuthForm({ ...authForm, password: e.target.value })}
    required
  />

  <button
    type="button"
    className="password-toggle"
    onClick={() => setShowPassword(!showPassword)}
    aria-label={showPassword ? 'Hide password' : 'Show password'}
  >
    {showPassword ? '🙈' : '👁'}
  </button>
</div>

          {error && <p className="error">{error}</p>}

          <button className="primary-btn" disabled={loading}>
            {loading ? 'Please wait...' : mode === 'login' ? 'Login' : 'Register'}
          </button>

          <p className="switch-auth">
            {mode === 'login' ? "Don't have an account?" : 'Already registered?'}
            <button type="button" onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setError('');
            }}>
              {mode === 'login' ? 'Register' : 'Login'}
            </button>
          </p>
        </form>
      </div>
    );
  }

  const customerPages = [
    'Dashboard', 'Wallet', 'Transfers', 'Transactions', 'Budgets', 'Support'
  ];

  const adminPages = [
  'Dashboard',
  'Admin',
  'Users',
  'Risk Flags',
  'Audit Logs'
];
  const supportPages = ['Dashboard', 'Support', 'Transactions'];

  const pages = user.role === 'administrator'
    ? adminPages
    : user.role === 'support_executive'
      ? supportPages
      : customerPages;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-mark small">F</span>
          <span>FinTrack</span>
        </div>

        <p className="nav-label">MENU</p>
        {pages.map(item => (
          <button
            key={item}
            className={`nav-item ${page === item ? 'active' : ''}`}
            onClick={() => loadPage(item)}
          >
            {item === 'Dashboard' ? '▦' :
             item === 'Wallet' ? '▣' :
             item === 'Transfers' ? '⇄' :
             item === 'Transactions' ? '↕' :
             item === 'Budgets' ? '◷' :
             item === 'Support' ? '◉' : '⚙'}
            <span>{item}</span>
          </button>
        ))}

        <div className="sidebar-bottom">
          <div className="user-info">
            <div className="avatar">{(user.name || user.email || 'U')[0].toUpperCase()}</div>
            <div>
              <strong>{user.name || 'FinTrack User'}</strong>
              <small>{user.role || 'customer'}</small>
            </div>
          </div>
          <button className="logout-btn" onClick={logout}>↪ Logout</button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div>
            <h2>{page}</h2>
            <p>Welcome back, {user.name || 'User'}!</p>
          </div>
          <button className="refresh-btn" onClick={refresh}>↻ Refresh</button>
        </header>

        {error && <div className="alert error">{error}</div>}
        {message && <div className="alert success">{message}</div>}
        {loading && <p className="loading-text">Loading...</p>}

        {page === 'Dashboard' && user.role === 'customer' && (
          <>
            <section className="welcome-card">
              <div>
                <p>FINANCIAL OVERVIEW</p>
                <h1>Manage your money smarter.</h1>
                <span>Track spending, manage budgets and transfer money securely.</span>
              </div>
                <div className="welcome-symbol">₹</div>
            </section>

            <section className="stats-grid">
              <div className="stat-card">
                <span>Wallet balance</span>
                <h2>{money(wallet?.balance)}</h2>
                <small>Available balance</small>
              </div>
              <div className="stat-card">
                <span>Total transactions</span>
                <h2>{transactions.length}</h2>
                <small>Recorded transactions</small>
              </div>
              <div className="stat-card">
                <span>Active budgets</span>
                <h2>{budgets.length}</h2>
                <small>Monthly budgets</small>
              </div>
              <div className="stat-card">
                <span>Support cases</span>
                <h2>{cases.length}</h2>
                <small>Your requests</small>
              </div>
            </section>

            <section className="panel">
              <div className="panel-heading">
                <h3>Recent transactions</h3>
                <button onClick={() => loadPage('Transactions')}>View all</button>
              </div>
              <TransactionTable rows={transactions.slice(0, 5)} money={money} />
            </section>
          </>
        )}

        {page === 'Wallet' && (
          <section className="content-grid">
            <div className="balance-card">
              <p>AVAILABLE WALLET BALANCE</p>
              <h1>{money(wallet?.balance)}</h1>
              <span>Indian Rupee (INR)</span>
            </div>
            <form className="panel form-panel" onSubmit={e =>
              submitAction(e, '/wallet/fund', { amount: Number(form.amount) }, 'Wallet funded successfully!')
            }>
              <h3>Add money to wallet</h3>
              <label>Amount (₹)</label>
              <input name="amount" type="number" min="1" step="1" value={form.amount} onChange={updateForm} required />
              <button className="primary-btn">Add funds</button>
            </form>
          </section>
        )}

        {page === 'Transfers' && (
          <>
            <form className="panel form-panel narrow" onSubmit={e =>
              submitAction(
                e,
                '/transfers/send',
                { receiver_id: Number(form.receiver_id), amount: Number(form.amount) },
                'Transfer completed!',
                { 'Idempotency-Key': `fintrack-${Date.now()}-${Math.random()}` }
              )
            }>
              <h3>Send money</h3>
              <label>Receiver user ID</label>
              <input name="receiver_id" type="number" min="1" value={form.receiver_id} onChange={updateForm} required />
              <label>Amount (₹)</label>
              <input name="amount" type="number" min="1" step="1" value={form.amount} onChange={updateForm} required />
              <button className="primary-btn">Transfer money</button>
            </form>
            <section className="panel">
              <h3>Transfer history</h3>
              <TransactionTable rows={transfers} money={money} />
            </section>
          </>
        )}

        {page === 'Transactions' && (
          <section className="panel">
            <h3>Transaction history</h3>
            <TransactionTable rows={transactions} money={money} />
          </section>
        )}

        {page === 'Budgets' && (
          <>
            <form className="panel form-panel narrow" onSubmit={e =>
              submitAction(e, '/budgets/add', {
                month: form.month,
                category: form.category,
                limit: Number(form.limit)
              }, 'Budget added successfully!')
            }>
              <h3>Create a budget</h3>
              <label>Month</label>
              <input name="month" type="month" value={form.month} onChange={updateForm} required />
              <label>Category</label>
              <select name="category" value={form.category} onChange={updateForm}>
                {['Food', 'Travel', 'Shopping', 'Bills', 'Education', 'Entertainment', 'Other'].map(x =>
                  <option key={x}>{x}</option>
                )}
              </select>
              <label>Limit (₹)</label>
              <input name="limit" type="number" min="1" value={form.limit} onChange={updateForm} required />
              <button className="primary-btn">Create budget</button>
            </form>
            <section className="stats-grid">
              {budgets.map(b => (
                <div className="stat-card" key={b.id}>
                  <span>{b.category} · {b.month}</span>
                  <h2>{money(b.spent)}</h2>
                  <small>Limit: {money(b.limit)} · {b.alert || ''}</small>
                </div>
              ))}
            </section>
          </>
        )}

        {page === 'Support' && (
          <>
            {user.role === 'customer' && (
              <form className="panel form-panel narrow" onSubmit={e =>
                submitAction(e, '/support/cases', {
                  subject: form.subject,
                  description: form.description,
                  priority: form.priority
                }, 'Support case created!')
              }>
                <h3>Create a support case</h3>
                <label>Subject</label>
                <input name="subject" value={form.subject} onChange={updateForm} required />
                <label>Description</label>
                <textarea name="description" value={form.description} onChange={updateForm} required />
                <label>Priority</label>
                <select name="priority" value={form.priority} onChange={updateForm}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
                <button className="primary-btn">Submit case</button>
              </form>
            )}
            <section className="panel">
              <h3>{user.role === 'customer' ? 'My support cases' : 'Customer support cases'}</h3>
              {cases.map(c => (
                <div className="case-row" key={c.id}>
  <div>
    <strong>#{c.id} — {c.subject}</strong>
    <p>{c.description}</p>
    {user.role === 'support_executive' && (
      <p>Customer: {c.customer_name || 'Customer'}</p>
    )}
  </div>

  <div>
    <span className="status">{c.status}</span>

    {user.role === 'support_executive' && (
      <div className="case-actions">
        <button onClick={() => updateSupportCase(c.id, 'in_progress')}>
          In Progress
        </button>

        <button onClick={() => updateSupportCase(c.id, 'resolved')}>
          Resolve
        </button>

        <button onClick={() => updateSupportCase(c.id, 'closed')}>
          Close
        </button>
      </div>
    )}
  </div>
</div>
              ))}
              {cases.length === 0 && <p>No support cases found.</p>}
            </section>
          </>
        )}

        {(page === 'Admin' || (page === 'Dashboard' && user.role === 'administrator')) && (
          <section className="stats-grid">
            {Object.entries(adminData || {}).map(([key, value]) => (
              <div className="stat-card" key={key}>
                <span>{key.replace(/([A-Z])/g, ' $1')}</span>
                <h2>{typeof value === 'object' ? JSON.stringify(value) : String(value)}</h2>
              </div>
            ))}
          </section>
        )}

{page === 'Users' && (
  <section className="panel">
    <h3>Customer Management</h3>
    <p>Total registered users: {adminUsers.length}</p>

    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>User ID</th>
            <th>Name</th>
            <th>Email</th>
            <th>Role</th>
            <th>Registered Date</th>
          </tr>
        </thead>
        <tbody>
          {adminUsers.map(u => (
            <tr key={u.id}>
              <td>#{u.id}</td>
              <td>{u.name}</td>
              <td>{u.email}</td>
              <td>{u.role}</td>
              <td>
                {u.created_at
                  ? new Date(u.created_at).toLocaleDateString('en-IN')
                  : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>

    {adminUsers.length === 0 && <p>No users found.</p>}
  </section>
)}

{page === 'Risk Flags' && (
  <section className="panel">
    <h3>Risk Management</h3>
    <p>Total risk flags: {riskFlags.length}</p>

    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Flag ID</th>
            <th>Transaction ID</th>
            <th>Customer</th>
            <th>Amount</th>
            <th>Rule</th>
            <th>Severity</th>
            <th>Status</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {riskFlags.map(flag => (
            <tr key={flag.flag_id}>
              <td>#{flag.flag_id}</td>
              <td>#{flag.transaction_id}</td>
              <td>
                {flag.customer_name}
                <br />
                {flag.customer_email}
              </td>
              <td>{money(flag.amount)}</td>
              <td>{flag.rule_code}</td>
              <td>{flag.severity}</td>
              <td>{flag.review_status}</td>
              <td>
                {flag.review_status === 'pending' ? (
                  <>
                    <button
                      onClick={async () => {
                        try {
                          await request(
                            `/admin/risk-flags/${flag.flag_id}/review`,
                            {
                              method: 'PUT',
                              body: JSON.stringify({ status: 'reviewed' })
                            }
                          );
                          await loadPage('Risk Flags');
                          setMessage('Risk flag marked as reviewed.');
                        } catch (err) {
                          setError(err.message);
                        }
                      }}
                    >
                      Review
                    </button>

                    <button
                      onClick={async () => {
                        try {
                          await request(
                            `/admin/risk-flags/${flag.flag_id}/review`,
                            {
                              method: 'PUT',
                              body: JSON.stringify({ status: 'cleared' })
                            }
                          );
                          await loadPage('Risk Flags');
                          setMessage('Risk flag cleared.');
                        } catch (err) {
                          setError(err.message);
                        }
                      }}
                    >
                      Clear
                    </button>
                  </>
                ) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>

    {riskFlags.length === 0 && <p>No risk flags found.</p>}
  </section>
)}

{page === 'Audit Logs' && (
  <section className="panel">
    <h3>System Audit Logs</h3>
    <p>Total recorded activities: {auditLogs.length}</p>

    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Log ID</th>
            <th>Actor</th>
            <th>Action</th>
            <th>Entity Type</th>
            <th>Entity ID</th>
            <th>Outcome</th>
            <th>Date & Time</th>
          </tr>
        </thead>
        <tbody>
          {auditLogs.map(log => (
            <tr key={log.id}>
              <td>#{log.id}</td>
              <td>{log.actor_name || `User ${log.actor_id || '—'}`}</td>
              <td>{log.action}</td>
              <td>{log.entity_type}</td>
              <td>{log.entity_id || '—'}</td>
              <td>{log.outcome || '—'}</td>
              <td>
                {log.timestamp
                  ? new Date(log.timestamp).toLocaleString('en-IN')
                  : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>

    {auditLogs.length === 0 && <p>No audit logs found.</p>}
  </section>
)}


        {page === 'Dashboard' && user.role === 'support_executive' && (
          <section className="panel">
            <h3>Support overview</h3>
            <p>Use Support to view and manage customer cases.</p>
            <button className="primary-btn" onClick={() => loadPage('Support')}>View support cases</button>
          </section>
        )}
      </main>
    </div>
  );
}


function TransactionTable({ rows, money }) {
  if (!rows || rows.length === 0) {
    return <p className="empty-state">No records found yet.</p>;
  }

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>ID</th>
            <th>Type</th>
            <th>Category</th>
            <th>Amount</th>
            <th>Description</th>
            <th>Date</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item, index) => {
            const isTransfer =
              item.direction === 'sent' ||
              item.direction === 'received';

            const description = item.description ||
              (item.direction === 'sent'
                ? `Transfer to User ${item.receiver_id}`
                : item.direction === 'received'
                  ? `Transfer from User ${item.sender_id}`
                  : '—');

            return (
              <tr key={item.id || index}>
                <td>#{item.id}</td>
                <td>
                  {item.direction
                    ? item.direction === 'sent' ? 'Sent' : 'Received'
                    : item.type || item.status || 'Transfer'}
                </td>
                <td>{item.category || 'Transfer'}</td>
                <td>{money(item.amount)}</td>
                <td>{description}</td>
                <td>
                  {item.created_at
                    ? new Date(item.created_at).toLocaleDateString('en-IN')
                    : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}


export default App;
