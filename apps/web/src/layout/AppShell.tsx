import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { NAV_GROUPS } from "./navConfig";
import { titleCase } from "../lib/format";

export function AppShell() {
  const { user, logout } = useAuth();
  if (!user) return null;

  return (
    <div className="app-shell">
      <nav className="sidebar">
        <div className="sidebar-brand">
          Chesstronics
          <small>Franchise Analytics</small>
        </div>
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((item) => !item.roles || item.roles.some((r) => user.roles.includes(r)));
          if (items.length === 0) return null;
          return (
            <div className="sidebar-group" key={group.label}>
              <div className="sidebar-group-label">{group.label}</div>
              {items.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === "/"}
                  className={({ isActive }) => `sidebar-link${isActive ? " active" : ""}`}
                >
                  {item.label}
                </NavLink>
              ))}
            </div>
          );
        })}
      </nav>
      <div className="main-area">
        <header className="topbar">
          <h1>Franchise Financial Settlement &amp; Analytics</h1>
          <div className="topbar-user">
            <span>
              {user.fullName} · {user.roles.map(titleCase).join(", ")}
            </span>
            <button className="btn btn-secondary" onClick={logout}>
              Log out
            </button>
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
