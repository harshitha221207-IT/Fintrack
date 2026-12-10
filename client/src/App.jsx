
import { useEffect, useState } from 'react';
import './App.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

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
        <div className="auth-showcase">
          <div className="auth-brand">
            <span className="brand-mark">F</span>
            <span>fintrack</span>
          </div>

          <div className="auth-message">
            <span className="eyebrow">YOUR FINANCIAL SPACE</span>
            <h1>Make every<br />rupee <em>count.</em></h1>
            <p>
              A clearer view of your money.
              Smarter ways to manage it.
              More control over what comes next.
            </p>
          </div>

          <div className="auth-decoration">
            <div className="decoration-orbit orbit-one"></div>
            <div className="decoration-orbit orbit-two"></div>
            <div className="decoration-core">₹</div>
            <span className="float-tag tag-one">Track</span>
            <span className="float-tag tag-two">Grow</span>
          </div>

          <span className="auth-footer">FINTRACK · PERSONAL FINANCE MANAGEMENT</span>
        </div>

        <div className="auth-form-side">
          <form className="auth-card" onSubmit={authenticate}>
            <div className="mobile-auth-brand">
              <span className="brand-mark">F</span>
              <strong>fintrack</strong>
            </div>

            <span className="eyebrow">
              {mode === 'login' ? 'WELCOME BACK' : 'GET STARTED'}
            </span>

            <h2>
              {mode === 'login' ? 'Sign in to your space.' : 'Create your account.'}
            </h2>

            <p className="auth-description">
              {mode === 'login'
                ? 'Enter your details to continue managing your finances.'
                : 'A smarter financial journey starts with one account.'}
            </p>

            {mode === 'register' && (
              <div className="auth-input-group">
                <label>Full name</label>
                <input
                  placeholder="Your name"
                  value={authForm.name}
                  onChange={e => setAuthForm({ ...authForm, name: e.target.value })}
                  required
                />
              </div>
            )}

            <div className="auth-input-group">
              <label>Email address</label>
              <input
                type="email"
                placeholder="you@example.com"
                value={authForm.email}
                onChange={e => setAuthForm({ ...authForm, email: e.target.value })}
                required
              />
            </div>

            <div className="auth-input-group">
              <label>Password</label>
              <div className="password-field">
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={authForm.password}
                  onChange={e => setAuthForm({ ...authForm, password: e.target.value })}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            {error && <p className="error">{error}</p>}
            {message && <p className="success">{message}</p>}

            <button className="primary-btn auth-submit" disabled={loading}>
              {loading
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Sign in →'
                  : 'Create account →'}
            </button>

            <p className="switch-auth">
              {mode === 'login'
                ? "New to FinTrack?"
                : 'Already have an account?'}
              <button
                type="button"
                onClick={() => {
                  setMode(mode === 'login' ? 'register' : 'login');
                  setError('');
                  setMessage('');
                }}
              >
                {mode === 'login' ? 'Create account' : 'Sign in'}
              </button>
            </p>
          </form>
        </div>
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
  <div className="dashboard-page">
    <section className="dashboard-heading">
      <div>
        <span className="eyebrow">YOUR FINANCIAL SPACE</span>
        <h1>Hello, {user.name?.split(' ')[0] || 'there'}.</h1>
        <p>Here's what's happening with your money today.</p>
      </div>
      <div className="dashboard-date">
        <span>Today</span>
        <strong>{new Date().toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric'
        })}</strong>
      </div>
    </section>

    <section className="overview-layout">
      <div className="overview-balance">
        <div className="balance-topline">
          <span>YOUR TOTAL BALANCE</span>
          <span className="balance-indicator">● Active wallet</span>
        </div>
        <h2>{money(wallet?.balance)}</h2>
        <p>Available to spend and transfer</p>
        <div className="balance-bottom">
          <span>FINTRACK WALLET</span>
          <span>INR · ₹</span>
        </div>
      </div>

      <div className="overview-side">
        <div className="mini-stat">
          <span>Transactions</span>
          <strong>{transactions.length}</strong>
          <small>Recorded activities</small>
        </div>
        <div className="mini-stat">
          <span>Monthly budgets</span>
          <strong>{budgets.length}</strong>
          <small>Budgets created</small>
        </div>
        <div className="mini-stat">
          <span>Support requests</span>
          <strong>{cases.length}</strong>
          <small>Submitted cases</small>
        </div>
      </div>
    </section>

    <section className="quick-section">
      <div className="section-heading">
        <div>
          <span className="eyebrow">TAKE ACTION</span>
          <h2>What would you like to do?</h2>
        </div>
      </div>

      <div className="quick-action-grid">
        <button onClick={() => loadPage('Wallet')} className="quick-action">
          <span className="quick-icon">＋</span>
          <strong>Add money</strong>
          <small>Fund your wallet</small>
          <span className="quick-arrow">↗</span>
        </button>

        <button onClick={() => loadPage('Transfers')} className="quick-action">
          <span className="quick-icon">⇄</span>
          <strong>Transfer</strong>
          <small>Send money securely</small>
          <span className="quick-arrow">↗</span>
        </button>

        <button onClick={() => loadPage('Budgets')} className="quick-action">
          <span className="quick-icon">◷</span>
          <strong>Plan budget</strong>
          <small>Manage monthly limits</small>
          <span className="quick-arrow">↗</span>
        </button>

        <button onClick={() => loadPage('Transactions')} className="quick-action">
          <span className="quick-icon">↗</span>
          <strong>Activity</strong>
          <small>View all transactions</small>
          <span className="quick-arrow">↗</span>
        </button>
      </div>
    </section>

    <section className="dashboard-bottom-grid">
      <div className="dashboard-activity">
        <div className="section-heading">
          <div>
            <span className="eyebrow">YOUR MONEY MOVEMENT</span>
            <h2>Recent activity</h2>
          </div>
          <button onClick={() => loadPage('Transactions')}>View all ↗</button>
        </div>
        <TransactionTable
          rows={transactions.slice(0, 5)}
          money={money}
        />
      </div>

      <div className="budget-snapshot">
        <div className="section-heading">
          <div>
            <span className="eyebrow">STAY ON TRACK</span>
            <h2>Budget snapshot</h2>
          </div>
          <button onClick={() => loadPage('Budgets')}>View ↗</button>
        </div>

        {budgets.length > 0 ? (
          budgets.slice(0, 4).map(b => {
            const spent = Number(b.spent ?? 0);
const limit = Number(b.budget_limit ?? b.limit ?? b.limit_minor_units ?? 0);

const rawPercentage = limit > 0
  ? (spent / limit) * 100
  : 0;

const percentage = Math.min(rawPercentage, 100);

            return (
              <div className="budget-item" key={b.id}>
                <div className="budget-item-top">
                  <strong>{b.category}</strong>
                  <span className={
  rawPercentage >= 100
    ? 'budget-danger'
    : rawPercentage >= 80
      ? 'budget-warning'
      : 'budget-normal'
}>
  {Math.round(rawPercentage)}%
</span>
                </div>
                <div className="budget-track">
                  <div
                    className="budget-progress"
                    style={{ width: `${percentage}%` }}
                  />
                </div>
                <small>{money(spent)} of {money(limit)}</small>
                {rawPercentage >= 100 ? (
  <small className="budget-alert-danger">
    ⚠ Budget exceeded!
  </small>
) : rawPercentage >= 80 ? (
  <small className="budget-alert-warning">
    ⚠ Approaching budget limit
  </small>
) : null}
              </div>
            );
          })
        ) : (
          <div className="budget-empty">
            <span>◷</span>
            <p>No budgets created yet.</p>
            <button onClick={() => loadPage('Budgets')}>
              Create your first budget ↗
            </button>
          </div>
        )}
      </div>
    </section>
  </div>
)}


        
{page === 'Wallet' && (
  <div className="wallet-page">
    <section className="wallet-heading">
      <div>
        <span className="eyebrow">YOUR MONEY, YOUR CONTROL</span>
        <h1>My wallet</h1>
        <p>Manage your balance, add funds and track personal spending.</p>
      </div>
    </section>

    <section className="wallet-layout">
      <div className="wallet-balance-panel">
        <div className="wallet-card-top">
          <span>FINTRACK WALLET</span>
          <span className="wallet-card-symbol">₹</span>
        </div>

        <div className="wallet-balance-content">
          <span>AVAILABLE BALANCE</span>
          <h2>{money(wallet?.balance)}</h2>
          <p>Indian Rupee · INR</p>
        </div>

        <div className="wallet-card-footer">
          <span>YOUR DIGITAL WALLET</span>
          <span>● ACTIVE</span>
        </div>
      </div>

      <form
        className="panel wallet-fund-panel"
        onSubmit={e =>
          submitAction(
            e,
            '/wallet/fund',
            { amount: Number(form.amount) },
            'Wallet funded successfully!'
          )
        }
      >
        <span className="eyebrow">ADD FUNDS</span>
        <h2>Top up your wallet</h2>
        <p>Enter the amount you want to add to your FinTrack wallet.</p>

        <label htmlFor="wallet-amount">Amount</label>

        <div className="wallet-amount-input">
          <span>₹</span>
          <input
            id="wallet-amount"
            name="amount"
            type="number"
            min="1"
            step="1"
            placeholder="0"
            value={form.amount}
            onChange={updateForm}
            required
          />
        </div>

        <div className="wallet-suggestions">
          <span>QUICK AMOUNT</span>
          <div>
            {[500, 1000, 2000, 5000].map(amount => (
              <button
                key={amount}
                type="button"
                onClick={() =>
                  updateForm({
                    target: {
                      name: 'amount',
                      value: String(amount)
                    }
                  })
                }
              >
                ₹{amount.toLocaleString('en-IN')}
              </button>
            ))}
          </div>
        </div>

        <button type="submit" className="primary-btn wallet-submit">
          Add money <span>↗</span>
        </button>

        <div className="wallet-secure-note">
          <span>◆</span>
          Your wallet balance is securely managed by FinTrack.
        </div>
      </form>
    </section>

    {/* PERSONAL EXPENSE FORM */}
    <section className="panel wallet-expense-panel">
      <div className="expense-heading">
        <div>
          <span className="eyebrow">TRACK YOUR SPENDING</span>
          <h2>Record a personal expense</h2>
          <p>Record purchases and deduct the amount from your wallet.</p>
        </div>
        <div className="expense-icon">↗</div>
      </div>

      <form
        onSubmit={e =>
          submitAction(
            e,
            '/wallet/expense',
            {
              amount: Number(form.amount),
              category: form.category,
              description: form.description
            },
            'Personal expense recorded successfully!'
          )
        }
      >
        <div className="expense-form-grid">
          <div className="expense-field">
            <label htmlFor="expense-amount">Expense Amount (₹)</label>
            <input
              id="expense-amount"
              name="amount"
              type="number"
              min="1"
              step="0.01"
              placeholder="Enter amount"
              value={form.amount}
              onChange={updateForm}
              required
            />
          </div>

          <div className="expense-field">
            <label htmlFor="expense-category">Category</label>
            <select
              id="expense-category"
              name="category"
              value={form.category}
              onChange={updateForm}
              required
            >
              <option value="Food">Food</option>
              <option value="Shopping">Shopping</option>
              <option value="Travel">Travel</option>
              <option value="Bills">Bills</option>
              <option value="Healthcare">Healthcare</option>
              <option value="Entertainment">Entertainment</option>
              <option value="Education">Education</option>
              <option value="Other">Other</option>
            </select>
          </div>

          <div className="expense-field expense-description">
            <label htmlFor="expense-description">Description</label>
            <input
              id="expense-description"
              name="description"
              type="text"
              maxLength="200"
              placeholder="e.g. Lunch, groceries, bus ticket..."
              value={form.description}
              onChange={updateForm}
            />
          </div>
        </div>

        <button type="submit" className="primary-btn expense-submit">
          Record expense <span>↗</span>
        </button>

        <p className="expense-note">
          This will deduct money from your wallet and add the expense to your
          transaction history.
        </p>
      </form>
    </section>
  </div>
)}

{page === 'Transfers' && (
  <div className="transfers-page">

    <section className="transfers-heading">
      <div>
        <span className="eyebrow">MOVE MONEY SECURELY</span>
        <h1>Transfers</h1>
        <p>Send money to other FinTrack users with ease.</p>
      </div>
    </section>

    <section className="transfer-overview">
      <div className="transfer-balance-card">
        <span>AVAILABLE WALLET BALANCE</span>
        <h2>{money(wallet?.balance)}</h2>
        <p>FinTrack Wallet · Indian Rupee (INR)</p>
        <div className="transfer-balance-footer">
          <span>● ACTIVE WALLET</span>
          <span>₹ INR</span>
        </div>
      </div>

      <div className="transfer-info-card">
        <div className="transfer-info-icon">⇄</div>
        <span>QUICK & SECURE</span>
        <h3>Send money easily</h3>
        <p>
          Transfer funds to another registered FinTrack
          user using their unique user ID.
        </p>
      </div>
    </section>

    <section className="transfer-content-grid">

      <form
        className="transfer-form-card"
        onSubmit={e =>
          submitAction(
            e,
            '/transfers/send',
            {
              receiver_id: Number(form.receiver_id),
              amount: Number(form.amount)
            },
            'Transfer completed!',
            {
              'Idempotency-Key':
                `fintrack-${Date.now()}-${Math.random()}`
            }
          )
        }
      >
        <div className="transfer-form-heading">
          <div>
            <span className="eyebrow">NEW TRANSFER</span>
            <h2>Send money</h2>
            <p>Enter the recipient details below.</p>
          </div>
          <span className="transfer-heading-icon">↗</span>
        </div>

        <div className="transfer-field">
          <label htmlFor="receiver-id">Recipient User ID</label>
          <input
            id="receiver-id"
            name="receiver_id"
            type="number"
            min="1"
            placeholder="Enter recipient ID"
            value={form.receiver_id}
            onChange={updateForm}
            required
          />
          <small>
            Enter the user ID of the registered recipient.
          </small>
        </div>

        <div className="transfer-field">
          <label htmlFor="transfer-amount">Transfer Amount</label>
          <div className="transfer-amount-input">
            <span>₹</span>
            <input
              id="transfer-amount"
              name="amount"
              type="number"
              min="1"
              step="1"
              placeholder="0.00"
              value={form.amount}
              onChange={updateForm}
              required
            />
          </div>
        </div>

        <div className="transfer-quick-amounts">
          <span>QUICK AMOUNT</span>
          <div>
            {[100, 500, 1000, 2000].map(amount => (
              <button
                type="button"
                key={amount}
                onClick={() =>
                  setForm(prev => ({
                    ...prev,
                    amount: String(amount)
                  }))
                }
              >
                ₹{amount.toLocaleString('en-IN')}
              </button>
            ))}
          </div>
        </div>

        <div className="transfer-note">
          <span>◆</span>
          Make sure the recipient user ID is correct
          before sending money.
        </div>

        <button
          type="submit"
          className="primary-btn transfer-submit"
          disabled={loading}
        >
          {loading ? 'Processing...' : 'Transfer money'}
          <span>↗</span>
        </button>
      </form>

      <div className="transfer-history-card">
        <div className="transfer-history-heading">
          <div>
            <span className="eyebrow">YOUR ACTIVITY</span>
            <h2>Recent transfers</h2>
          </div>
          <span className="transfer-count">
            {transfers.length} records
          </span>
        </div>

        {transfers.length > 0 ? (
          <div className="transfer-history-list">
            {transfers.slice(0, 8).map((item, index) => {
              const sent = item.direction === 'sent';

              return (
                <div
                  className="transfer-history-item"
                  key={item.id || index}
                >
                  <div className={`transfer-history-icon ${
                    sent ? 'sent' : 'received'
                  }`}>
                    {sent ? '↗' : '↙'}
                  </div>

                  <div className="transfer-history-details">
                    <strong>
                      {sent
                        ? `To User ${item.receiver_id || ''}`
                        : `From User ${item.sender_id || ''}`}
                    </strong>
                    <small>
                      {item.created_at
                        ? new Date(item.created_at).toLocaleDateString('en-IN')
                        : 'Transfer'}
                    </small>
                  </div>

                  <div className="transfer-history-amount">
                    <strong className={sent ? 'sent-text' : 'received-text'}>
                      {sent ? '−' : '+'}
                      {money(item.amount)}
                    </strong>
                    <small>
                      {sent ? 'Sent' : 'Received'}
                    </small>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="transfer-empty">
            <span>⇄</span>
            <h3>No transfers yet</h3>
            <p>Your recent transfers will appear here.</p>
          </div>
        )}
      </div>

    </section>
  </div>
)}

       
{page === 'Transactions' && (
  <div className="transactions-page">

    <div className="transactions-heading">
      <div>
        <span className="eyebrow">FINANCIAL OVERVIEW</span>
        <h1>Transactions</h1>
        <p>Track and review your financial activity.</p>
      </div>
    </div>

    <div className="transactions-summary">
      <div className="transaction-summary-card">
        <span>TOTAL TRANSACTIONS</span>
        <h2>{transactions.length}</h2>
        <small>Recorded activities</small>
      </div>

      <div className="transaction-summary-card">
        <span>TOTAL INCOME</span>
        <h2>
          {money(
            transactions
              .filter(t => String(t.type).toLowerCase() === 'income')
              .reduce((sum, t) => sum + Number(t.amount || 0), 0)
          )}
        </h2>
        <small>Money received</small>
      </div>

      <div className="transaction-summary-card">
        <span>TOTAL EXPENSES</span>
        <h2>
          {money(
            transactions
              .filter(t => String(t.type).toLowerCase() === 'expense')
              .reduce((sum, t) => sum + Number(t.amount || 0), 0)
          )}
        </h2>
        <small>Money spent</small>
      </div>
    </div>

    <section className="transactions-table-card">
      <div className="transactions-table-heading">
        <div>
          <span className="eyebrow">ACTIVITY HISTORY</span>
          <h2>All transactions</h2>
          <p>Your recorded financial activities in one place.</p>
        </div>

        <span className="transaction-count">
          {transactions.length} records
        </span>
      </div>

      {transactions.length > 0 ? (
        <div className="transactions-table-wrapper">
          <TransactionTable
            rows={transactions}
            money={money}
          />
        </div>
      ) : (
        <div className="transactions-empty">
          <span>▤</span>
          <h3>No transactions found</h3>
          <p>Your transactions will appear here once recorded.</p>
        </div>
      )}
    </section>

  </div>
)}


        
{page === 'Budgets' && (
  <div className="budgets-page">

    <div className="budgets-heading">
      <div>
        <span className="eyebrow">SMART MONEY MANAGEMENT</span>
        <h1>Budgets</h1>
        <p>Set spending limits and stay in control of your money.</p>
      </div>
    </div>

    <div className="budget-overview-card">
      <div>
        <span>YOUR ACTIVE BUDGETS</span>
        <h2>{budgets.length}</h2>
        <p>Track your monthly spending categories.</p>
      </div>
      <div className="budget-overview-icon">◷</div>
    </div>

    <div className="budget-content-grid">

      <form
        className="budget-create-card"
        onSubmit={e =>
          submitAction(
            e,
            '/budgets/add',
            {
              month: form.month,
              category: form.category,
              limit: Number(form.limit)
            },
            'Budget created successfully!'
          )
        }
      >
        <div className="budget-card-heading">
          <span className="eyebrow">PLAN AHEAD</span>
          <h2>Create a budget</h2>
          <p>Set a monthly spending limit for a category.</p>
        </div>

        <div className="budget-field">
          <label>Budget Month</label>
          <input
            name="month"
            type="month"
            value={form.month}
            onChange={updateForm}
            required
          />
        </div>

        <div className="budget-field">
          <label>Category</label>
          <select
            name="category"
            value={form.category}
            onChange={updateForm}
            required
          >
            {[
              'Food',
              'Travel',
              'Shopping',
              'Bills',
              'Education',
              'Entertainment',
              'Other'
            ].map(category => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </div>

        <div className="budget-field">
          <label>Monthly Limit (₹)</label>
          <input
            name="limit"
            type="number"
            min="1"
            step="1"
            placeholder="Enter budget amount"
            value={form.limit}
            onChange={updateForm}
            required
          />
        </div>

        <button
          type="submit"
          className="primary-btn budget-submit"
          disabled={loading}
        >
          {loading ? 'Creating...' : 'Create budget'}
          <span>＋</span>
        </button>
      </form>

      <section className="budget-list-card">
        <div className="budget-list-heading">
          <div>
            <span className="eyebrow">YOUR PLAN</span>
            <h2>Budget categories</h2>
          </div>
          <span className="budget-total-count">
            {budgets.length} budgets
          </span>
        </div>

        {budgets.length > 0 ? (
          <div className="budget-category-list">
            {budgets.map((budget, index) => {
              const limit = Number(
  budget.budget_limit ?? budget.limit ?? budget.limit_minor_units ?? 0
);

              const spent = Number(
                budget.spent ?? budget.spent_minor_units ?? 0
              );

              const rawPercentage = limit > 0
  ? (spent / limit) * 100
  : 0;

const percentage = Math.min(rawPercentage, 100);

              return (
                <div
                  className="budget-category-item"
                  key={budget.id || index}
                >
                  <div className="budget-category-top">
                    <div>
                      <strong>{budget.category}</strong>
                      <small>{budget.month}</small>
                    </div>

                   <span className={
  rawPercentage >= 100
    ? 'budget-danger'
    : rawPercentage >= 80
      ? 'budget-warning'
      : 'budget-normal'
}>
  {Math.round(rawPercentage)}%
</span>
                  </div>

                  <div className="budget-progress-track">
                    <div
                      className="budget-progress-fill"
                      style={{ width: `${percentage}%` }}
                    />
                  </div>

                  <div className="budget-category-bottom">
                    <span>Spent: {money(spent)}</span>
                    <span>Limit: {money(limit)}</span>
                  </div>
                  {rawPercentage >= 100 ? (
  <p className="budget-alert budget-alert-danger">
    ⚠ Budget exceeded! You have crossed your spending limit.
  </p>
) : rawPercentage >= 80 ? (
  <p className="budget-alert budget-alert-warning">
    ⚠ Warning! You are approaching your budget limit.
  </p>
) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="budget-empty">
            <span>◷</span>
            <h3>No budgets created</h3>
            <p>Create your first budget to start tracking spending.</p>
          </div>
        )}
      </section>

    </div>
  </div>
)}

        
{page === 'Support' && (
  <div className="support-page">

    <div className="support-heading">
      <div>
        <span className="eyebrow">WE ARE HERE TO HELP</span>
        <h1>Support Center</h1>
        <p>
          {user.role === 'customer'
            ? 'Get assistance with your FinTrack account.'
            : 'Review and manage customer support requests.'}
        </p>
      </div>
    </div>

    {user.role === 'customer' && (
      <div className="support-intro-card">
        <div>
          <span>NEED ASSISTANCE?</span>
          <h2>How can we help you today?</h2>
          <p>
            Submit a support request and our team will
            get back to you.
          </p>
        </div>
        <div className="support-intro-icon">✉</div>
      </div>
    )}

    <div className="support-content-grid">

      {user.role === 'customer' && (
        <form
          className="support-form-card"
          onSubmit={e =>
            submitAction(
              e,
              '/support/cases',
              {
                subject: form.subject,
                description: form.description,
                priority: form.priority
              },
              'Support case created!'
            )
          }
        >
          <div className="support-card-heading">
            <span className="eyebrow">CONTACT SUPPORT</span>
            <h2>Create a support case</h2>
            <p>Describe your issue so we can assist you.</p>
          </div>

          <div className="support-field">
            <label>Subject</label>
            <input
              name="subject"
              placeholder="Briefly describe your issue"
              value={form.subject}
              onChange={updateForm}
              required
            />
          </div>

          <div className="support-field">
            <label>Description</label>
            <textarea
              name="description"
              placeholder="Explain your issue in detail..."
              rows="5"
              value={form.description}
              onChange={updateForm}
              required
            />
          </div>

          <div className="support-field">
            <label>Priority level</label>
            <select
              name="priority"
              value={form.priority}
              onChange={updateForm}
            >
              <option value="low">Low priority</option>
              <option value="medium">Medium priority</option>
              <option value="high">High priority</option>
            </select>
          </div>

          <button
            className="primary-btn support-submit"
            type="submit"
            disabled={loading}
          >
            {loading ? 'Submitting...' : 'Submit support case'}
            <span>↗</span>
          </button>
        </form>
      )}

      <section className="support-cases-card">
        <div className="support-cases-heading">
          <div>
            <span className="eyebrow">CASE MANAGEMENT</span>
            <h2>
              {user.role === 'customer'
                ? 'My support cases'
                : 'Customer support cases'}
            </h2>
          </div>

          <span className="support-case-count">
            {cases.length} cases
          </span>
        </div>

        {cases.length > 0 ? (
          <div className="support-case-list">
            {cases.map(c => (
              <div className="support-case-item" key={c.id}>

                <div className="support-case-main">
                  <div className="support-case-number">
                    CASE #{c.id}
                  </div>

                  <h3>{c.subject}</h3>
                  <p>{c.description}</p>

                  {user.role === 'support_executive' && (
                    <small className="support-customer-name">
                      Customer: {c.customer_name || 'Customer'}
                    </small>
                  )}
                </div>

                <div className="support-case-side">
                  <span className={`support-status status-${String(c.status).toLowerCase().replace(/_/g, '-')}`}>
                    {String(c.status).replace(/_/g, ' ')}
                  </span>

                  {user.role === 'support_executive' && (
                    <div className="support-case-actions">
                      <button
                        type="button"
                        onClick={() =>
                          updateSupportCase(c.id, 'in_progress')
                        }
                      >
                        In Progress
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          updateSupportCase(c.id, 'resolved')
                        }
                      >
                        Resolve
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          updateSupportCase(c.id, 'closed')
                        }
                      >
                        Close
                      </button>
                    </div>
                  )}
                </div>

              </div>
            ))}
          </div>
        ) : (
          <div className="support-empty">
            <span>✉</span>
            <h3>No support cases yet</h3>
            <p>
              {user.role === 'customer'
                ? 'Your submitted support requests will appear here.'
                : 'There are currently no customer cases to manage.'}
            </p>
          </div>
        )}
      </section>

    </div>
  </div>
)}


        
{(page === 'Admin' || (page === 'Dashboard' && user.role === 'administrator')) && (
  <div className="admin-dashboard">

    <div className="admin-heading">
      <div>
        <span className="eyebrow">SYSTEM CONTROL CENTER</span>
        <h1>Administrator Dashboard</h1>
        <p>Monitor and manage your FinTrack platform.</p>
      </div>

      <div className="admin-heading-icon">⌘</div>
    </div>

    <div className="admin-welcome-card">
      <div>
        <span>ADMINISTRATOR ACCESS</span>
        <h2>Platform Overview</h2>
        <p>
          Review system statistics and monitor platform activity
          from one place.
        </p>
      </div>
      <div className="admin-welcome-icon">▦</div>
    </div>

    <div className="admin-stats-heading">
      <div>
        <span className="eyebrow">LIVE STATISTICS</span>
        <h2>System Metrics</h2>
      </div>
      <span>{Object.keys(adminData || {}).length} metrics</span>
    </div>

    <section className="admin-metrics-grid">
      {Object.entries(adminData || {}).map(([key, value], index) => (
        <div className="admin-metric-card" key={key}>
          <div className="admin-metric-top">
            <span className="admin-metric-icon">
              {['▦', '↗', '◉', '◷'][index % 4]}
            </span>
            <span className="admin-metric-number">
              {String(index + 1).padStart(2, '0')}
            </span>
          </div>

          <span className="admin-metric-label">
            {key.replace(/([A-Z])/g, ' $1')}
          </span>

          <h3>
            {value === null
              ? '—'
              : typeof value === 'object'
                ? JSON.stringify(value)
                : String(value)}
          </h3>
        </div>
      ))}

      {Object.keys(adminData || {}).length === 0 && (
        <div className="admin-empty">
          <h3>No statistics available</h3>
          <p>System metrics will appear here when data is available.</p>
        </div>
      )}
    </section>

    <div className="admin-shortcuts">
      <h2>Administration Tools</h2>
      <p>Manage different areas of your FinTrack platform.</p>

      <div className="admin-shortcut-grid">
        <button type="button" onClick={() => loadPage('Users')}>
          <span>♙</span>
          <strong>User Management</strong>
          <small>View registered users</small>
        </button>

        <button type="button" onClick={() => loadPage('Risk Flags')}>
          <span>⚑</span>
          <strong>Risk Management</strong>
          <small>Review flagged transactions</small>
        </button>

        <button type="button" onClick={() => loadPage('Audit Logs')}>
          <span>▤</span>
          <strong>Audit Logs</strong>
          <small>Monitor system activities</small>
        </button>
      </div>
    </div>

  </div>
)}



{page === 'Users' && (
  <section className="management-page">
    <div className="management-heading">
      <div>
        <span className="page-eyebrow">ADMINISTRATION</span>
        <h2>Customer Management</h2>
        <p>View and manage registered FinTrack users.</p>
      </div>
      <div className="management-count">
        <span>Total Users</span>
        <strong>{adminUsers.length}</strong>
      </div>
    </div>

    <div className="management-panel">
      <div className="management-panel-heading">
        <div>
          <h3>Registered Users</h3>
          <p>Customer and administrator account directory</p>
        </div>
        <span className="record-count">
          {adminUsers.length} records
        </span>
      </div>

      {adminUsers.length > 0 ? (
        <div className="table-wrap">
          <table className="modern-table">
            <thead>
              <tr>
                <th>User ID</th>
                <th>Name</th>
                <th>Email Address</th>
                <th>Role</th>
                <th>Registered Date</th>
              </tr>
            </thead>
            <tbody>
              {adminUsers.map(u => (
                <tr key={u.id}>
                  <td><span className="id-label">#{u.id}</span></td>
                  <td className="table-primary-text">{u.name}</td>
                  <td>{u.email}</td>
                  <td>
                    <span className={`role-badge ${u.role}`}>
                      {u.role}
                    </span>
                  </td>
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
      ) : (
        <div className="empty-state">
          <span>👥</span>
          <h3>No users found</h3>
          <p>Registered accounts will appear here.</p>
        </div>
      )}
    </div>
  </section>
)}

{page === 'Risk Flags' && (
  <section className="management-page">
    <div className="management-heading">
      <div>
        <span className="page-eyebrow">SECURITY CENTER</span>
        <h2>Risk Management</h2>
        <p>Monitor suspicious transactions and review flagged activity.</p>
      </div>
      <div className="management-count">
        <span>Total Flags</span>
        <strong>{riskFlags.length}</strong>
      </div>
    </div>

    <div className="risk-summary">
      <div className="risk-summary-card">
        <span>Pending Review</span>
        <strong>
          {riskFlags.filter(f => f.review_status === 'pending').length}
        </strong>
      </div>
      <div className="risk-summary-card">
        <span>Reviewed</span>
        <strong>
          {riskFlags.filter(f => f.review_status === 'reviewed').length}
        </strong>
      </div>
      <div className="risk-summary-card">
        <span>Cleared</span>
        <strong>
          {riskFlags.filter(f => f.review_status === 'cleared').length}
        </strong>
      </div>
    </div>

    <div className="management-panel">
      <div className="management-panel-heading">
        <div>
          <h3>Flagged Transactions</h3>
          <p>Review suspicious financial activity</p>
        </div>
        <span className="record-count">
          {riskFlags.length} records
        </span>
      </div>

      {riskFlags.length > 0 ? (
        <div className="table-wrap">
          <table className="modern-table">
            <thead>
              <tr>
                <th>Flag ID</th>
                <th>Transaction</th>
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
                  <td><span className="id-label">#{flag.flag_id}</span></td>
                  <td>#{flag.transaction_id}</td>
                  <td>
                    <div className="customer-cell">
                      <strong>{flag.customer_name || 'Unknown'}</strong>
                      <span>{flag.customer_email || '—'}</span>
                    </div>
                  </td>
                  <td className="table-primary-text">
                    {money(flag.amount)}
                  </td>
                  <td>{flag.rule_code}</td>
                  <td>
                    <span className={`severity-badge ${(flag.severity || '').toLowerCase()}`}>
                      {flag.severity || 'Unknown'}
                    </span>
                  </td>
                  <td>
                    <span className={`status-badge ${flag.review_status}`}>
                      {flag.review_status}
                    </span>
                  </td>
                  <td>
                    {flag.review_status === 'pending' ? (
                      <div className="risk-actions">
                        <button
                          className="review-btn"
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
                          className="clear-btn"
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
                      </div>
                    ) : (
                      <span className="completed-label">Completed</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-state">
          <span>🛡️</span>
          <h3>No risk flags found</h3>
          <p>There are currently no flagged transactions.</p>
        </div>
      )}
    </div>
  </section>
)}

{page === 'Audit Logs' && (
  <section className="management-page">
    <div className="management-heading">
      <div>
        <span className="page-eyebrow">SYSTEM MONITORING</span>
        <h2>Audit Logs</h2>
        <p>Track important activities performed across FinTrack.</p>
      </div>
      <div className="management-count">
        <span>Total Activities</span>
        <strong>{auditLogs.length}</strong>
      </div>
    </div>

    <div className="management-panel">
      <div className="management-panel-heading">
        <div>
          <h3>Activity History</h3>
          <p>Recorded system events and user actions</p>
        </div>
        <span className="record-count">
          {auditLogs.length} records
        </span>
      </div>

      {auditLogs.length > 0 ? (
        <div className="table-wrap">
          <table className="modern-table">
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
                  <td><span className="id-label">#{log.id}</span></td>
                  <td className="table-primary-text">
                    {log.actor_name || `User ${log.actor_id || '—'}`}
                  </td>
                  <td>{log.action}</td>
                  <td>{log.entity_type || '—'}</td>
                  <td>{log.entity_id || '—'}</td>
                  <td>
                    <span className={`status-badge ${(log.outcome || '').toLowerCase()}`}>
                      {log.outcome || '—'}
                    </span>
                  </td>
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
      ) : (
        <div className="empty-state">
          <span>📋</span>
          <h3>No audit records found</h3>
          <p>System activities will appear here when recorded.</p>
        </div>
      )}
    </div>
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
