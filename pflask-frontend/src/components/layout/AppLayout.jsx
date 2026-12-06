import { useState } from "react";
import { useNavigate, NavLink } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";

const ROLES_OPERACION_UI = ["admin", "administrador", "empleado"];
const ROLES_ADMIN_UI = ["admin", "administrador"];

const NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard", ic: "▦" },
  { to: "/eventos", label: "Eventos", ic: "✓" },
  { to: "/reservas", label: "Reservar Cancha", ic: "▤" },
  //{ to: "/mis-reservas", label: "Mis Reservas y Pagos", ic: "📋", roles: ["cliente"] }, 
  { to: "/pagos", label: "Caja y Pagos", ic: "₳", roles: ROLES_OPERACION_UI },
  { to: "/admin/canchas", label: "Canchas", ic: "◉", roles: ROLES_ADMIN_UI },
  { to: "/admin/eventos", label: "Administración", ic: "◔", roles: ROLES_OPERACION_UI },
  { to: "/reportes", label: "Reportes", ic: "📊", roles: ROLES_ADMIN_UI },
  { to: "/analitica", label: "Analitica", ic: "◧", roles: ROLES_ADMIN_UI },
];

export const AppLayout = ({ children, title = "Panel", subtitle = "" }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");

  const inicial =
    user?.nombre_completo?.trim()?.[0] ||
    user?.nombre?.[0] ||
    user?.username?.[0] ||
    "U";

  // FORZAMOS LA LECTURA DEL ROL DESDE CUALQUIER PROPIEDAD POSIBLE
  const rawRole = user?.rol || user?.role || user?.tipo_usuario || "sin_rol";
  const userRole = String(rawRole).toLowerCase().trim();

  const items = NAV_ITEMS.filter((item) => {
    if (item.admin) return ["admin", "administrador"].includes(userRole);
    if (item.roles) {
      const rolesPermitidos = item.roles.map(r => r.toLowerCase().trim());
      return rolesPermitidos.includes(userRole);
    }
    return true;
  });

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="dot">C</span>
          Canchas
        </div>

        {/* ==========================================
            ESPÍA TEMPORAL: Esto te dirá qué rol lee el sistema
            ========================================== */}
        <div style={{ fontSize: '11px', color: 'gray', padding: '0 20px', marginBottom: '10px' }}>
          Rol detectado: <strong>{userRole}</strong>
        </div>
        {/* ========================================== */}

        <div>
          <div className="nav-label">Menú</div>
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `nav-item ${isActive ? "active" : ""}`
              }
            >
              <span className="ic">{item.ic}</span>
              {item.label}
            </NavLink>
          ))}
        </div>

        <div>
          <div className="nav-label">General</div>
          <button className="nav-item" onClick={handleLogout}>
            <span className="ic">⏻</span>Cerrar sesión
          </button>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div className="search">
            🔍<input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar..."
              disabled
              title="Buscador deshabilitado (no funcional)"
            />
          </div>
          <div className="user">
            <div className="avatar">{inicial}</div>
          </div>
        </div>

        <div className="header-row">
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <button
              className="btn-back"
              onClick={() => navigate(-1)}
              title="Volver a la pantalla anterior"
            >
              ←
            </button>
            <div>
              <h1>{title}</h1>
              {subtitle && <p className="subtitle">{subtitle}</p>}
            </div>
          </div>
        </div>

        {children}
      </main>
    </div>
  );
};

export default AppLayout;