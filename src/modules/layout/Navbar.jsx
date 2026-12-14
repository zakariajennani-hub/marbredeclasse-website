import { useState, useEffect } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";

import "./Navbar.css";

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [staffSession, setStaffSession] = useState(() => Boolean(sessionStorage.getItem("marbre_staff_access")) && !localStorage.getItem("marbre_admin_token"));
  useEffect(() => {
    const refresh = () => setStaffSession(Boolean(sessionStorage.getItem("marbre_staff_access")) && !localStorage.getItem("marbre_admin_token"));
    window.addEventListener("marbre-staff-auth", refresh);
    window.addEventListener("storage", refresh);
    return () => {window.removeEventListener("marbre-staff-auth", refresh);window.removeEventListener("storage", refresh);};
  }, []);
  const { pathname } = useLocation();
  // In the restricted sales workspace, staff have no navigation to storefront pages.
  const inStaffCrm = pathname.startsWith("/admin/") && staffSession;
  if (inStaffCrm) return null;

  const closeMenu = () => {
    setMenuOpen(false);
  };

  return (
    <header className="navbar-premium">
      <button
        type="button"
        className="navbar-menu-btn"
        onClick={() => setMenuOpen((prev) => !prev)}
        aria-label="Ouvrir le menu"
      >
        {menuOpen ? "✕" : "☰"}
      </button>

      <Link to="/" className="navbar-logo-text" onClick={closeMenu}>
        MARBRE DE CLASSE
      </Link>

      <nav className={menuOpen ? "navbar-links open" : "navbar-links"}>
        <NavLink to="/" onClick={closeMenu}>
          Accueil
        </NavLink>

        <NavLink to="/produits" onClick={closeMenu}>
  Tables
</NavLink>

<NavLink to="/vasques/configurateur" onClick={closeMenu}>
  Vasques
</NavLink>

<NavLink to="/chaises" onClick={closeMenu}>
  Chaises
</NavLink>

        <NavLink to="/sur-mesure" onClick={closeMenu}>
          Sur mesure
        </NavLink>

        <NavLink to="/table-a-manger" onClick={closeMenu}>
  Table à manger
</NavLink>

        <NavLink to="/contact" onClick={closeMenu}>
          Contactez-nous
        </NavLink>
      </nav>

    
    </header>
  );
}