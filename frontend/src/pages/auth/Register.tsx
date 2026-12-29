import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../../context/AuthContext';

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [role, setRole] = useState<'student' | 'admin'>('student');
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await register(name, email, password, role);
      navigate('/', { replace: true }); // HomeRedirect will pick up the new auth state and route correctly
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        const msg = err.response?.data?.message;
        setError(typeof msg === 'string' ? msg : 'Registration failed. Please try again.');
      } else {
        setError('Registration failed. Please try again.');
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
          <li>Registration creates a candidate or staff account for this portal only.</li>
          <li>Candidates see the examinations published to them and their own results.</li>
          <li>Staff accounts create examinations, add questions and publish results.</li>
        </ul>
      </aside>

      <main className="auth-main">
        <div className="auth-card">
          <div className="auth-card-head">
            <h2>Create an account</h2>
            <p>Register for access to the examination portal.</p>
          </div>

          <div className="auth-card-body">
            {error && <div className="notice notice-error">{error}</div>}

            <form onSubmit={handleSubmit}>
              <div className="field">
                <label className="label" htmlFor="reg-name">Full name <span className="req">*</span></label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  autoComplete="name"
                  placeholder="As printed on your record"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="input"
                />
              </div>

              <div className="field">
                <label className="label" htmlFor="reg-email">Email address <span className="req">*</span></label>
                <input
                  id="reg-email"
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
                <label className="label" htmlFor="reg-password">Password <span className="req">*</span></label>
                <input
                  id="reg-password"
                  type="password"
                  required
                  autoComplete="new-password"
                  placeholder="Choose a password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input"
                />
              </div>

              <div className="field" style={{ marginBottom: 18 }}>
                <label className="label" htmlFor="reg-role">Account type</label>
                <select
                  id="reg-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as 'student' | 'admin')}
                  className="select"
                >
                  <option value="student">Candidate (student)</option>
                  <option value="admin">Examination staff (administrator)</option>
                </select>
                <span className="hint">Staff accounts can create and publish examinations.</span>
              </div>

              <button type="submit" id="register-submit" disabled={loading} className="btn btn-primary btn-lg btn-block">
                {loading ? 'Creating account…' : 'Create account'}
              </button>
            </form>
          </div>

          <div className="auth-card-foot">
            <span>Already registered?</span>
            <Link to="/login">Sign in</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
