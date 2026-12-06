import { useEffect, useState, useRef } from "react";
import { api } from "../services/api";
import axios from "axios";

interface Reserva {
  id: number;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  estado: string;
  motivo_cancelacion: string | null;
  cancha: {
    id: number;
    nombre: string;
    deporte: string;
  };
}

interface Pago {
  id_pago: number;
  id_reserva: number;
  metodo_pago: string;
  estado_pago: string;
  monto: number;
  comprobante: string | null;
  referencia: string;
  fecha_pago: string;
}

function MisReservasPage() {
  const [reservas, setReservas] = useState<Reserva[]>([]);
  const [pagos, setPagos] = useState<Pago[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [subiendo, setSubiendo] = useState<number | null>(null);

  const [timeLeft, setTimeLeft] = useState<{ [key: number]: string }>({});
  const fileInputsRef = useRef<{ [key: number]: HTMLInputElement | null }>({});
  const recargadoRef = useRef<{ [key: number]: boolean }>({});

  // NUEVO: Función para calcular la hora exacta de vencimiento (fecha_pago + 15 min)
  const calcularHoraVencimiento = (fechaPagoStr: string) => {
    if (!fechaPagoStr) return "-";
    const fecha = new Date(new Date(fechaPagoStr).getTime() + 15 * 60000);
    const horas = fecha.getHours().toString().padStart(2, '0');
    const minutos = fecha.getMinutes().toString().padStart(2, '0');
    return `${horas}:${minutos}`;
  };

  const cargarDatos = () => {
    setCargando(true);
    Promise.all([
      api.get<Reserva[]>("/reservas/historial"),
      api.get<Pago[]>("/pagos"),
    ])
      .then(([resReservas, resPagos]) => {
        setReservas(resReservas.data);
        setPagos(resPagos.data);
      })
      .catch(() => setError("Error al cargar la información. Intenta de nuevo."))
      .finally(() => setCargando(false));
  };

  useEffect(() => {
    cargarDatos();
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      const nuevosTiempos: { [key: number]: string } = {};
      let debeRecargar = false;

      pagos.forEach((p) => {
        if (['pendiente', 'pendiente_validacion'].includes(p.estado_pago) && !p.comprobante && p.fecha_pago) {
          const fechaPago = new Date(p.fecha_pago).getTime();
          const limite = fechaPago + (15 * 60 * 1000);
          const diferencia = limite - new Date().getTime();

          if (diferencia > 0) {
            const minutos = Math.floor((diferencia / 1000 / 60) % 60);
            const segundos = Math.floor((diferencia / 1000) % 60);
            nuevosTiempos[p.id_pago] = `${minutos.toString().padStart(2, '0')}:${segundos.toString().padStart(2, '0')}`;
          } else {
            nuevosTiempos[p.id_pago] = "Expirado";

            if (!recargadoRef.current[p.id_pago]) {
              recargadoRef.current[p.id_pago] = true;
              debeRecargar = true;
            }
          }
        }
      });

      setTimeLeft(nuevosTiempos);

      if (debeRecargar) {
        setTimeout(() => {
          cargarDatos();
        }, 1000);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [pagos]);

  const handleCancelar = async (id: number) => {
    const motivo = prompt("¿Por qué deseas cancelar esta reserva?");
    if (motivo === null) return;

    try {
      await api.put(`/reservas/${id}/cancelar`, { motivo: motivo || "Cancelada por el usuario" });
      alert("Reserva cancelada exitosamente");
      cargarDatos();
    } catch (err: any) {
      alert(err.response?.data?.error || "Error al cancelar la reserva.");
    }
  };

  const handleSubirComprobante = async (idPago: number, file: File) => {
    const formData = new FormData();
    formData.append("comprobante", file);

    setSubiendo(idPago);
    try {
      // Usamos axios directamente para evitar que tu interceptor de api.ts 
      // modifique el Content-Type y rompa el archivo.
      const token = localStorage.getItem('token');
      await axios.post(
        `http://localhost:5000/api/pagos/${idPago}/comprobante`,
        formData,
        {
          headers: {
            // NO pongas "Content-Type": "multipart/form-data". 
            // Axios lo pone solo con el boundary correcto.
            "Authorization": `Bearer ${token}`
          }
        }
      );

      alert("✅ Comprobante subido correctamente. El personal lo validará en breve.");
      cargarDatos();
    } catch (err: any) {
      alert(err.response?.data?.error || "Error al subir el comprobante.");
    } finally {
      setSubiendo(null);
    }
  };

  if (cargando) return <p style={{ padding: "20px" }}>Cargando tu historial...</p>;

  return (
    <div style={{ padding: "20px 0" }}>
      <h2 style={{ marginBottom: "15px" }}>Mis Reservas y Pagos</h2>
      <p style={{ color: "#666", marginBottom: "20px" }}>
        Aquí puedes ver el historial de tus reservas y subir el comprobante de pago si aún no lo has hecho.
      </p>

      {error && <p style={{ color: "red", padding: "10px", background: "#ffeeee", borderRadius: "5px" }}>{error}</p>}

      {reservas.length === 0 ? (
        <p>No tienes reservas registradas aún.</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", background: "#fff" }}>
            <thead>
              <tr style={{ background: "#f4f4f4", textAlign: "left" }}>
                <th style={{ padding: "12px", border: "1px solid #ddd" }}>Cancha</th>
                <th style={{ padding: "12px", border: "1px solid #ddd" }}>Fecha</th>
                <th style={{ padding: "12px", border: "1px solid #ddd" }}>Horario</th>
                <th style={{ padding: "12px", border: "1px solid #ddd" }}>Estado Reserva</th>
                <th style={{ padding: "12px", border: "1px solid #ddd" }}>Estado Pago</th>
                {/* NUEVA COLUMNA */}
                <th style={{ padding: "12px", border: "1px solid #ddd" }}>Vence a las</th>
                <th style={{ padding: "12px", border: "1px solid #ddd" }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {reservas.map((r) => {
                const pago = pagos.find((p) => p.id_reserva === r.id);
                const tiempoRestante = pago ? timeLeft[pago.id_pago] : null;
                // NUEVO: Calculamos la hora límite
                const horaLimite = pago ? calcularHoraVencimiento(pago.fecha_pago) : "-";

                return (
                  <tr key={r.id}>
                    <td style={{ padding: "12px", border: "1px solid #ddd" }}>
                      {r.cancha.nombre} <br />
                      <small style={{ color: "#666" }}>({r.cancha.deporte})</small>
                    </td>
                    <td style={{ padding: "12px", border: "1px solid #ddd" }}>{r.fecha}</td>
                    <td style={{ padding: "12px", border: "1px solid #ddd" }}>
                      {r.hora_inicio.substring(0, 5)} - {r.hora_fin.substring(0, 5)}
                    </td>
                    <td style={{ padding: "12px", border: "1px solid #ddd", fontWeight: "bold" }}>
                      <span style={{
                        color: r.estado === 'confirmada' ? 'green' : (r.estado === 'cancelada' || r.estado === 'expirada') ? 'red' : 'orange'
                      }}>
                        {r.estado.toUpperCase()}
                      </span>
                    </td>

                    <td style={{ padding: "12px", border: "1px solid #ddd" }}>
                      {pago ? (
                        <div>
                          <div style={{ fontWeight: "bold", marginBottom: "5px" }}>
                            {pago.estado_pago.replace('_', ' ').toUpperCase()}
                          </div>
                          <div style={{ fontSize: "0.9rem", color: "#666", marginBottom: "8px" }}>
                            Monto: Bs {pago.monto.toFixed(2)}
                          </div>

                          {tiempoRestante && (
                            <div style={{
                              color: tiempoRestante === "Expirado" ? "red" : "#e11d48",
                              fontWeight: "bold",
                              marginBottom: "8px",
                              fontSize: "0.9rem"
                            }}>
                              ⏱️ Tiempo restante: {tiempoRestante}
                            </div>
                          )}

                          {!pago.comprobante && ['pendiente', 'pendiente_validacion'].includes(pago.estado_pago) && (
                            <div>
                              <input
                                type="file"
                                accept=".jpg,.jpeg,.png,.pdf"
                                style={{ display: "none" }}
                                ref={(el) => { fileInputsRef.current[pago.id_pago] = el; }}
                                onChange={(e) => {
                                  if (e.target.files && e.target.files[0]) {
                                    handleSubirComprobante(pago.id_pago, e.target.files[0]);
                                  }
                                }}
                              />
                              <button
                                onClick={() => fileInputsRef.current[pago.id_pago]?.click()}
                                disabled={subiendo === pago.id_pago || tiempoRestante === "Expirado"}
                                style={{
                                  padding: "6px 12px",
                                  background: tiempoRestante === "Expirado" ? "#ccc" : "#0F7F82",
                                  color: "white",
                                  border: "none",
                                  borderRadius: "4px",
                                  cursor: tiempoRestante === "Expirado" ? "not-allowed" : "pointer",
                                  fontSize: "0.85rem"
                                }}
                              >
                                {subiendo === pago.id_pago ? "Subiendo..." : "📤 Subir Comprobante"}
                              </button>
                            </div>
                          )}

                          {pago.comprobante && (
                            <div style={{ color: "green", fontSize: "0.9rem", fontWeight: "bold" }}>
                              ✓ Comprobante enviado
                            </div>
                          )}
                        </div>
                      ) : (
                        <span style={{ color: "#999" }}>Sin pago registrado</span>
                      )}
                    </td>

                    {/* NUEVA CELDA CON LA HORA LÍMITE */}
                    <td style={{ padding: "12px", border: "1px solid #ddd", fontWeight: "bold" }}>
                      {pago && ['pendiente', 'pendiente_validacion'].includes(pago.estado_pago) && !pago.comprobante ? (
                        <span style={{ color: "#d97706" }}>{horaLimite} hs</span>
                      ) : (
                        <span style={{ color: "#999" }}>-</span>
                      )}
                    </td>

                    <td style={{ padding: "12px", border: "1px solid #ddd" }}>
                      {(r.estado === "pendiente" || r.estado === "confirmada") && (
                        <button
                          onClick={() => handleCancelar(r.id)}
                          style={{ padding: "6px 12px", background: "#dc3545", color: "white", border: "none", borderRadius: "4px", cursor: "pointer", fontSize: "0.85rem" }}
                        >
                          Cancelar
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default MisReservasPage;