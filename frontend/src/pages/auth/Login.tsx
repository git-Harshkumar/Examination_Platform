import { useState, type FormEvent } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../../context/AuthContext';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email.trim(), password);
      navigate('/', { replace: true }); // HomeRedirect reads updated auth state and routes by role
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        if (!err.response) {
          setError('Cannot reach the server. Is the backend running on port 3000?');
          return;
        }
        const msg = err.response.data?.message;
        setError(typeof msg === 'string' ? msg : 'Invalid email or password.');
      } else {
        setError('Invalid email or password.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth">
      <aside className="auth-brand">
        <div className="mark">EP</div>
        <div>
          <p className="kicker">Examination Cell</p>
          <h1>Online Examination System</h1>
        </div>
        <ul>
          <li>Sign in with the credentials issued by your examination cell.</li>
          <li>An examination is timed from the moment it is started.</li>
          <li>Marks and answer sheets are published under My results.</li>
        </ul>
      </aside>

      <main className="auth-main">
        <div className="auth-card">
          <div className="auth-card-head">
            <h2>Sign in</h2>
            <p>Candidate and staff access to the examination portal.</p>
          </div>

          <div className="auth-card-body">
            {error && <div className="notice notice-error">{error}</div>}

            <form onSubmit={handleSubmit}>
              <div className="field">
                <label className="label" htmlFor="login-email">Email address</label>
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="input"
                />
              </div>

              <div className="field">
                <label className="label" htmlFor="login-password">Password</label>
                <input
                  id="login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input"
                />
              </div>

              <div className="field" style={{ marginBottom: 18 }}>
                <label className="label" style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 }}>
                  <input type="checkbox" />
                  Keep me signed in on this device
                </label>
              </div>

              <button type="submit" id="login-submit" disabled={loading} className="btn btn-primary btn-lg btn-block">
                {loading ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          </div>

          <div className="auth-card-foot">
            <span>No account yet?</span>
            <Link to="/register">Create an account</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
