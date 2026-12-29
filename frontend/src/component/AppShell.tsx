import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { initials } from '../lib/format';

type NavKey = 'exams' | 'results' | 'new-exam' | 'profile';

interface AppShellProps {
  active?: NavKey;
  children: ReactNode;
}

/**
 * Institutional page frame: utility band, application bar with role-aware
 * navigation, signed-in user block. Every page except the exam runner renders
 * inside this shell.
 */
const AppShell = ({ active, children }: AppShellProps) => {
  const { user, isAdmin, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const links: { key: NavKey; to: string; label: string }[] = isAdmin
    ? [
        { key: 'exams', to: '/admin', label: 'Examinations' },
        { key: 'new-exam', to: '/admin/exams/create', label: 'Create examination' },
      ]
    : [
        { key: 'exams', to: '/student', label: 'Examinations' },
        { key: 'results', to: '/student/results', label: 'My results' },
      ];

  return (
    <div className="shell">
      <div className="band">
        <div className="band-inner">
          <strong>Online Examination System</strong>
          <span>Examination Cell · Academic session 2026–27</span>
        </div>
      </div>

      <header className="appbar">
        <div className="appbar-inner">
          <div className="brand">
            <span className="brand-name">Examination Portal</span>
            <span className="brand-sub">{isAdmin ? 'Administration' : 'Student services'}</span>
          </div>

          <nav className="nav" aria-label="Primary">
            {links.map((link) => (
              <Link
                key={link.key}
                to={link.to}
                className={active === link.key ? 'active' : undefined}
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <div className="appbar-user">
            <div className="user-chip" data-initials={initials(user?.name)}>
              <span className="name">{user?.name ?? 'Signed in'}</span>
              <span className="role">{isAdmin ? 'Administrator' : 'Student'}</span>
            </div>
            <button type="button" className="btn btn-sm" onClick={handleLogout}>
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="main">{children}</main>
    </div>
  );
};

export default AppShell;
