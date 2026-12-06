import { useEffect, useState, useRef, useMemo, type ChangeEvent } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import "../App.css";
import { useAuth } from '../context/AuthContext';
import { AppLayout } from '../components/layout/AppLayout';
import { pagosService } from '../services/pagos';
import CampoContrasena from '../components/CampoContrasena';
import MisReservasPage from "./MisReservasPage";
import {
  DIAS_MAX_ANTICIPACION,
  DURACION_MAX_H,
  DURACION_MIN_H,
  HORA_ATENCION_MAX,
  HORA_ATENCION_MIN,
  MINUTOS_TOLERANCIA_LLEGADA,
  REQUISITOS_PASSWORD,
  aNumero,
  errorNumero,
  esNumeroValido,
  fechaReservaValida,
  hoyISO,
  horaFinPosterior,
  horasDeDuracion,
  minutosAHora,
  minutosDeHora,
  minutosDesdeInicio,
  rangoFechaReserva,
  rangoFechasValido,
  textoVacio,
  validarAltaCliente,
  soloDigitos,
  soloDigitosCelular,
  assetUrl,
} from '../utils/validaciones';

// ============================================================
// INTERFACES
// ============================================================
interface Cancha {
  id: number;
  nombre: string;
  deporte: string;
  precio_hora: number;
  techada: boolean;
  estado: string;
  ubicacion?: string;
  superficie?: string;
  id_categoria?: number;
  categoria?: string;
  imagen_url?: string;
  horario_apertura?: string | null;
  horario_cierre?: string | null;
  dias_atencion?: string | null;
}

interface Reserva {
  id_reserva: number;
  cancha: string;
  id_cancha: number;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  duracion: string;
  estado: string;
  precio_hora: number;
  monto_total?: number | null;
  expira_en?: string | null;
  canal_origen?: string;
  motivo_cancelacion: string | null;
}

type EstadoSlot = "libre" | "ocupado" | "expirado" | "bloqueado" | "evento";

interface SlotHorario {
  hora_inicio: string;
  hora_fin: string;
  disponible: boolean;
  estado?: EstadoSlot;
  motivo: string | null;
  minutos_transcurridos?: number;
  precio_hora?: number;
  monto_estimado?: number;
}

interface ReservaAdmin extends Reserva {
  cliente: string;
  id_cliente: number;
}

interface Cliente {
  id_cliente: number;
  nombre_completo: string;
  ci: string;
  email: string | null;
}

interface Bloqueo {
  id_bloqueo: number;
  cancha: string;
  id_cancha: number;
  fecha_inicio: string;
  fecha_fin: string;
  hora_inicio: string;
  hora_fin: string;
  motivo: string;
  estado: string;
}

interface Categoria {
  id_categoria: number;
  nombre: string;
  descripcion: string | null;
}

// ============================================================
// HELPERS
// ============================================================
const DURACIONES_COMUNES = [1, 1.5, 2, 2.5, 3, 4];

function validaReserva(datos: { fecha: string; hora: string; duracion: unknown }): string {
  if (textoVacio(datos.fecha)) return "Selecciona la fecha de la reserva.";
  if (!fechaReservaValida(datos.fecha)) {
    return `La fecha debe estar entre hoy y ${DIAS_MAX_ANTICIPACION} días de anticipación.`;
  }

  const duracion = aNumero(datos.duracion);
  if (!esNumeroValido(duracion, { min: DURACION_MIN_H, max: DURACION_MAX_H })) {
    return errorNumero("La duración", { min: DURACION_MIN_H, max: DURACION_MAX_H });
  }

  const inicioMin = minutosDeHora(datos.hora);
  if (!Number.isFinite(inicioMin)) return "Selecciona una hora de inicio válida.";
  if (datos.hora < HORA_ATENCION_MIN || datos.hora > HORA_ATENCION_MAX) {
    return `La hora debe estar entre las ${HORA_ATENCION_MIN} y las ${HORA_ATENCION_MAX}.`;
  }

  const minutosTarde = minutosDesdeInicio(datos.fecha, datos.hora);
  if (Number.isFinite(minutosTarde) && minutosTarde > MINUTOS_TOLERANCIA_LLEGADA) {
    return `Ese horario ya comenzó hace ${Math.floor(minutosTarde)} minuto(s). Solo puedes reservar hasta ${MINUTOS_TOLERANCIA_LLEGADA} minutos después del inicio.`;
  }

  const finMin = inicioMin + Math.round((duracion as number) * 60);
  if (finMin > minutosDeHora(HORA_ATENCION_MAX)) {
    return `La reserva terminaría a las ${minutosAHora(finMin)}, fuera del horario de atención (${HORA_ATENCION_MIN} a ${HORA_ATENCION_MAX}).`;
  }
  return "";
}

function estadoDeSlot(slot: SlotHorario): EstadoSlot {
  if (slot.estado) return slot.estado;
  if (slot.disponible) return "libre";
  const motivo = (slot.motivo || "").toLowerCase();
  if (motivo.includes("hora pasada") || motivo.includes("expirad")) return "expirado";
  if (motivo.includes("bloquead")) return "bloqueado";
  if (motivo.includes("evento")) return "evento";
  return "ocupado";
}

function etiquetaDeSlot(slot: SlotHorario): string {
  const estado = estadoDeSlot(slot);
  if (estado === "libre") return "libre";
  if (estado === "expirado") return "expirado";
  if (estado === "ocupado") return "ocupado";
  if (estado === "bloqueado") return "bloqueada";
  return "evento";
}

const bs = (monto: number) => `Bs ${monto.toFixed(2)}`;

// ============================================================
// COMPONENTE
// ============================================================
function ReservasPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const usuario = useMemo(() => {
  if (!user) return null;
  return {
    id_usuario: user.id_usuario || user.id || 0,
    username: user.username || '',
    rol: user.rol || user.role || '',
    id_cliente: user.id_cliente ?? null,
    id_administrador: user.id_administrador ?? null,
    id_empleado: user.id_empleado ?? null,
    nombre_completo:
      user.nombre_completo ||
      `${user.nombre || ''} ${user.apellido || ''}`.trim() ||
      user.username ||
      'Usuario',
  };
}, [user]);

  const esCliente = usuario?.rol === 'cliente';
  const esEmpleado = usuario?.rol === 'empleado';
  const esAdmin = usuario?.rol === 'admin' || usuario?.rol === 'administrador';
  const esStaff = esEmpleado || esAdmin;

  const gestionCategoriasRef = useRef<HTMLDivElement>(null);
  const bloqueosRef = useRef<HTMLDivElement>(null);

  // ESTADOS GENERALES
  const [canchas, setCanchas] = useState<Cancha[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [slots, setSlots] = useState<SlotHorario[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  // ESTADOS CLIENTE
  const [idCancha, setIdCancha] = useState("");
  const [fecha, setFecha] = useState("");
  const [hora, setHora] = useState("");
  const [duracion, setDuracion] = useState("1");
  const [mensajeReserva, setMensajeReserva] = useState<{
    texto: string;
    tipo: "success" | "error" | "info";
  } | null>(null);
  const [, setReservas] = useState<Reserva[]>([]);
  const [filtroReservas] = useState<"todas" | "vigentes">("todas");
  const [reservaPagando, setReservaPagando] = useState<Reserva | null>(null);
  const [modalReserva, setModalReserva] = useState(false);
  const [qrPago, setQrPago] = useState<{ url: string; idPago: number; metodo: string } | null>(null);
  const [cargandoSlots, setCargandoSlots] = useState(false);
  
  // PESTAÑA ACTIVA DEL CLIENTE
  const [vistaCliente, setVistaCliente] = useState<"canchas" | "historial">("canchas");

  // ESTADOS EMPLEADO / ADMIN
  const [reservasAdmin, setReservasAdmin] = useState<ReservaAdmin[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [filtroFecha, setFiltroFecha] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("");
  const [reservaCancelandoAdmin, setReservaCancelandoAdmin] = useState<ReservaAdmin | null>(null);
  const [motivoCancelacion, setMotivoCancelacion] = useState("");

  // MODIFICAR RESERVA DESDE ADMIN/EMPLEADO
  const [reservaModificandoAdmin, setReservaModificandoAdmin] = useState<ReservaAdmin | null>(null);
  const [modAdminFecha, setModAdminFecha] = useState("");
  const [modAdminHora, setModAdminHora] = useState("");
  const [modAdminDuracion, setModAdminDuracion] = useState("1");
  const [modAdminIdCancha, setModAdminIdCancha] = useState("");

  // RESERVA PRESENCIAL
  const [modalReservaPresencial, setModalReservaPresencial] = useState(false);
  const [busquedaCliente, setBusquedaCliente] = useState("");
  const [presIdCliente, setPresIdCliente] = useState("");
  const [presIdCancha, setPresIdCancha] = useState("");
  const [presFecha, setPresFecha] = useState("");
  const [presHora, setPresHora] = useState("");
  const [presDuracion, setPresDuracion] = useState("1");
  const [presMetodoPago, setPresMetodoPago] = useState("efectivo");
  const [slotsPres, setSlotsPres] = useState<SlotHorario[]>([]);
  const [cargandoSlotsPres, setCargandoSlotsPres] = useState(false);
  const [presMensaje, setPresMensaje] = useState<{
    texto: string;
    tipo: "success" | "error" | "info";
  } | null>(null);

  // REGISTRAR CLIENTE
  const [modalRegistrarCliente, setModalRegistrarCliente] = useState(false);
  const [regNombre, setRegNombre] = useState("");
  const [regApellido, setRegApellido] = useState("");
  const [regCi, setRegCi] = useState("");
  const [regCelular, setRegCelular] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regUsername, setRegUsername] = useState("");
  const [regContrasena, setRegContrasena] = useState("");
  const [regMensaje, setRegMensaje] = useState<{
    texto: string;
    tipo: "success" | "error" | "info";
  } | null>(null);

  // BLOQUEOS
  const [bloqueos, setBloqueos] = useState<Bloqueo[]>([]);
  const [modalBloqueo, setModalBloqueo] = useState(false);
  const [bloIdCancha, setBloIdCancha] = useState("");
  const [bloFechaInicio, setBloFechaInicio] = useState("");
  const [bloFechaFin, setBloFechaFin] = useState("");
  const [bloHoraInicio, setBloHoraInicio] = useState("");
  const [bloHoraFin, setBloHoraFin] = useState("");
  const [bloMotivo, setBloMotivo] = useState("");
  const [bloMensaje, setBloMensaje] = useState<{
    texto: string;
    tipo: "success" | "error" | "info";
  } | null>(null);

  // GESTIÓN CATEGORÍAS
  const [verGestionCategorias, setVerGestionCategorias] = useState(false);
  const [modalCategoria, setModalCategoria] = useState(false);
  const [catEditando, setCatEditando] = useState<Categoria | null>(null);
  const [catFormNombre, setCatFormNombre] = useState("");
  const [catFormDescripcion, setCatFormDescripcion] = useState("");
  const [catMensaje, setCatMensaje] = useState<{
    texto: string;
    tipo: "success" | "error" | "info";
  } | null>(null);

  // Aviso de llegada tarde
  const minutosTardeReserva = minutosDesdeInicio(fecha, hora);
  const avisoLlegadaReserva =
    fecha === hoyISO() &&
    Number.isFinite(minutosTardeReserva) &&
    minutosTardeReserva >= 0 &&
    minutosTardeReserva <= MINUTOS_TOLERANCIA_LLEGADA;

  const minutosTardePresencial = minutosDesdeInicio(presFecha, presHora);
  const avisoLlegadaPresencial =
    presFecha === hoyISO() &&
    Number.isFinite(minutosTardePresencial) &&
    minutosTardePresencial >= 0 &&
    minutosTardePresencial <= MINUTOS_TOLERANCIA_LLEGADA;

  const minutosTardeModAdmin = minutosDesdeInicio(modAdminFecha, modAdminHora);
  const avisoLlegadaModAdmin =
    modAdminFecha === hoyISO() &&
    Number.isFinite(minutosTardeModAdmin) &&
    minutosTardeModAdmin >= 0 &&
    minutosTardeModAdmin <= MINUTOS_TOLERANCIA_LLEGADA;

  // Total estimado
  const canchaSeleccionada = canchas.find((c) => String(c.id) === idCancha);
  const duracionNum = parseFloat(duracion) || 0;
  const slotSeleccionado = slots.find((s) => s.hora_inicio === hora);
  const finEsperado =
    hora && duracionNum > 0
      ? minutosAHora(minutosDeHora(hora) + Math.round(duracionNum * 60))
      : "";
  const montoEstimado =
    slotSeleccionado &&
    slotSeleccionado.hora_fin === finEsperado &&
    typeof slotSeleccionado.monto_estimado === "number"
      ? slotSeleccionado.monto_estimado
      : (canchaSeleccionada?.precio_hora ?? 0) * duracionNum;

  const presCanchaSeleccionada = canchas.find((c) => String(c.id) === presIdCancha);
  const presDuracionNum = parseFloat(presDuracion) || 0;
  const presSlotSeleccionado = slotsPres.find((s) => s.hora_inicio === presHora);
  const presFinEsperado =
    presHora && presDuracionNum > 0
      ? minutosAHora(minutosDeHora(presHora) + Math.round(presDuracionNum * 60))
      : "";
  const presMontoEstimado =
    presSlotSeleccionado &&
    presSlotSeleccionado.hora_fin === presFinEsperado &&
    typeof presSlotSeleccionado.monto_estimado === "number"
      ? presSlotSeleccionado.monto_estimado
      : (presCanchaSeleccionada?.precio_hora ?? 0) * presDuracionNum;

  // ============================================================
  // EFECTOS Y CARGA DE DATOS
  // ============================================================
  useEffect(() => {
    if (verGestionCategorias && gestionCategoriasRef.current) {
      setTimeout(() => gestionCategoriasRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
    }
  }, [verGestionCategorias]);

  useEffect(() => {
    const interceptor = axios.interceptors.request.use((config) => {
      const token = localStorage.getItem('token');
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      return config;
    });
    return () => axios.interceptors.request.eject(interceptor);
  }, []);

  const cargarCategorias = () => {
    axios.get<Categoria[]>("http://127.0.0.1:5000/api/categorias")
      .then((res) => setCategorias(res.data))
      .catch((err) => console.error(err));
  };

  useEffect(() => {
    axios.get<Cancha[]>("http://127.0.0.1:5000/api/canchas")
      .then((res) => setCanchas(res.data))
      .catch(() => setError("No se pudo conectar con el backend. ¿Está corriendo flask run?"))
      .finally(() => setCargando(false));
    cargarCategorias();
  }, []);

  const cargarReservas = (filtro: "todas" | "vigentes" = filtroReservas) => {
    if (!usuario || !esCliente || !usuario.id_cliente) return;
    const url = filtro === "vigentes"
      ? `http://127.0.0.1:5000/api/reservas/${usuario.id_cliente}/vigentes`
      : `http://127.0.0.1:5000/api/reservas/${usuario.id_cliente}`;
    axios.get<Reserva[]>(url)
      .then((res) => setReservas(res.data))
      .catch((err) => console.error(err));
  };

  useEffect(() => {
    if (usuario && esCliente) cargarReservas(filtroReservas);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtroReservas, usuario?.id_cliente]);

  const cargarDisponibilidad = (
    idCancha: number,
    fecha: string,
    duracion: number
  ) => {
    if (!idCancha || !fecha || !duracion) {
      setSlots([]);
      setCargandoSlots(false);
      return;
    }

    setCargandoSlots(true);
    axios
      .get<{ horarios: SlotHorario[] }>(
        `http://127.0.0.1:5000/api/canchas/${idCancha}/disponibilidad` +
          `?fecha=${fecha}&duracion=${duracion}`
      )
      .then((res) => {
        const horarios = res.data.horarios || [];
        setSlots(horarios);
        setHora((actual) => {
          if (!actual) return actual;
          const slot = horarios.find((s) => s.hora_inicio === actual);
          if (!slot) return actual;
          return slot.disponible ? actual : "";
        });
      })
      .catch(() => setSlots([]))
      .finally(() => setCargandoSlots(false));
  };

  useEffect(() => {
    cargarDisponibilidad(
      parseInt(idCancha) || 0,
      fecha,
      parseFloat(duracion) || 1
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idCancha, fecha, duracion]);

  useEffect(() => {
    const id = parseInt(presIdCancha) || 0;
    const dur = parseFloat(presDuracion) || 1;
    if (!modalReservaPresencial || !id || !presFecha) {
      setSlotsPres([]);
      setCargandoSlotsPres(false);
      return;
    }

    setCargandoSlotsPres(true);
    axios
      .get<{ horarios: SlotHorario[] }>(
        `http://127.0.0.1:5000/api/canchas/${id}/disponibilidad` +
          `?fecha=${presFecha}&duracion=${dur}`
      )
      .then((res) => {
        const horarios = res.data.horarios || [];
        setSlotsPres(horarios);
        setPresHora((actual) => {
          if (!actual) return actual;
          const slot = horarios.find((s) => s.hora_inicio === actual);
          if (!slot) return actual;
          return slot.disponible ? actual : "";
        });
      })
      .catch(() => setSlotsPres([]))
      .finally(() => setCargandoSlotsPres(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalReservaPresencial, presIdCancha, presFecha, presDuracion]);

  const cargarReservasAdmin = () => {
    const params = new URLSearchParams();
    if (filtroFecha) params.append("fecha", filtroFecha);
    if (filtroEstado) params.append("estado", filtroEstado);
    axios.get<ReservaAdmin[]>(`http://127.0.0.1:5000/api/admin/reservas?${params.toString()}`)
      .then((res) => setReservasAdmin(res.data))
      .catch((err) => console.error(err));
  };

  const cargarClientes = () => {
    axios.get<Cliente[]>("http://127.0.0.1:5000/api/clientes")
      .then((res) => setClientes(res.data))
      .catch((err) => console.error(err));
  };

  const cargarBloqueos = () => {
    axios.get<Bloqueo[]>("http://127.0.0.1:5000/api/bloqueos")
      .then((res) => setBloqueos(res.data))
      .catch((err) => console.error(err));
  };

  useEffect(() => {
    if (esStaff) {
      cargarReservasAdmin();
      cargarClientes();
    }
    cargarBloqueos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuario?.rol, filtroFecha, filtroEstado]);

  // ============================================================
  // ACCIONES CLIENTE
  // ============================================================
  const abrirModalReserva = (canchaId?: number) => {
    const primeraDisponible = canchas.find((c) => c.estado === "disponible");
    if (canchaId !== undefined) {
      setIdCancha(String(canchaId));
    } else if (primeraDisponible) {
      setIdCancha(String(primeraDisponible.id));
    }
    setFecha("");
    setHora("");
    setDuracion("1");
    setMensajeReserva(null);
    setModalReserva(true);
  };

  const cerrarModalReserva = () => {
    setModalReserva(false);
    setMensajeReserva(null);
  };

  const handleReserva = async (e: any) => {
    e.preventDefault();
    if (!usuario || !usuario.id_cliente) return;

    const falla = validaReserva({ fecha, hora, duracion });
    if (falla) {
      setMensajeReserva({ texto: `❌ ${falla}`, tipo: "error" });
      return;
    }

    const metodo = "qr";

    const bloqueoConflicto = bloqueos.find(
      (b) =>
        b.id_cancha === parseInt(idCancha) &&
        b.estado === 'activo' &&
        fecha >= b.fecha_inicio &&
        fecha <= b.fecha_fin
    );

    if (bloqueoConflicto) {
      setMensajeReserva({
        texto: `❌ La cancha está bloqueada por "${bloqueoConflicto.motivo}" del ${bloqueoConflicto.fecha_inicio} al ${bloqueoConflicto.fecha_fin}. Puedes reservar después del ${bloqueoConflicto.fecha_fin}.`,
        tipo: "error",
      });
      return;
    }

    if (slots.length > 0) {
      const slot = slots.find((s) => s.hora_inicio === hora);
      if (slot && !slot.disponible) {
        setMensajeReserva({
          texto: `❌ El horario ${hora} no está disponible: ${slot.motivo}. Elige otro.`,
          tipo: "error",
        });
        return;
      }
    }

    setMensajeReserva({ texto: "Procesando...", tipo: "info" });

    try {
      const response = await axios.post("http://127.0.0.1:5000/api/reservas", {
        id_cancha: parseInt(idCancha),
        id_cliente: usuario.id_cliente,
        fecha_reserva: fecha,
        hora_inicio: hora,
        duracion: parseFloat(duracion),
        metodo_pago: metodo,
      });
      const idReserva = response.data.id_reserva;
      const avisoLlegada = response.data.advertencia
        ? ` ⏱️ ${response.data.advertencia}`
        : "";
      setMensajeReserva({
        texto: `✅ Reserva creada. Monto a pagar: ${bs(Number(response.data.monto_total || 0))}. Generando QR...`,
        tipo: "success",
      });
      cargarReservas();

      if (idReserva) {
        try {
          const pago = await axios.post(
            `http://127.0.0.1:5000/api/reservas/${idReserva}/pagar`,
            { metodo_pago: metodo },
          );
          setMensajeReserva({
            texto: `✅ ${pago.data.mensaje} Monto: ${bs(Number(pago.data.monto_pagado || 0))}.${avisoLlegada}`,
            tipo: "success",
          });
          cargarReservas();
          if (pago.data.id_pago) {
            const url = await pagosService.qrPago(pago.data.id_pago);
            setQrPago({ url, idPago: pago.data.id_pago, metodo });
          }
        } catch (errPago: any) {
          setMensajeReserva({
            texto:
              `⚠️ Reserva #${idReserva} creada, pero no se pudo registrar el pago: ` +
              (errPago.response?.data?.error || "error inesperado") +
              ". Usa el botón Pagar de la reserva.",
            tipo: "error",
          });
        }
      }
    } catch (err: any) {
      const msg =
        err.response?.data?.error ||
        (err.request ? "Error de red." : "Error inesperado.");
      setMensajeReserva({ texto: `❌ ${msg}`, tipo: "error" });
    }
  };

  const handlePagar = async (e: any) => {
    e.preventDefault();
    if (!reservaPagando) return;
    try {
      const r = await axios.post(`http://127.0.0.1:5000/api/reservas/${reservaPagando.id_reserva}/pagar`, {
        metodo_pago: "qr",
      });
      alert(`✅ ${r.data.mensaje}\nMonto pagado: ${bs(Number(r.data.monto_pagado || 0))}`);
      setReservaPagando(null);
      cargarReservas();
      if (r.data.id_pago) {
        try {
          const url = await pagosService.qrPago(r.data.id_pago);
          setQrPago({ url, idPago: r.data.id_pago, metodo: "qr" });
        } catch {
          /* si falla el QR, el pago ya quedó registrado igual */
        }
      }
    } catch (err: any) {
      alert(`❌ ${err.response?.data?.error || "Error al procesar el pago."}`);
    }
  };

  // ============================================================
  // ACCIONES ADMIN/EMPLEADO
  // ============================================================
  const handleCancelarAdmin = async (e: any) => {
    e.preventDefault();
    if (!reservaCancelandoAdmin) return;
    try {
      const r = await axios.put(`http://127.0.0.1:5000/api/admin/reservas/${reservaCancelandoAdmin.id_reserva}/cancelar-admin`, { motivo: motivoCancelacion });
      alert(`✅ ${r.data.mensaje}`);
      setReservaCancelandoAdmin(null);
      setMotivoCancelacion("");
      cargarReservasAdmin();
    } catch (err: any) {
      alert(`❌ ${err.response?.data?.error || "Error al cancelar."}`);
    }
  };

  const abrirModalModificarAdmin = (r: ReservaAdmin) => {
    setReservaModificandoAdmin(r);
    setModAdminFecha(r.fecha);
    setModAdminHora(r.hora_inicio);
    const horas = horasDeDuracion(r.duracion);
    setModAdminDuracion(String(horas ?? DURACION_MIN_H));
    setModAdminIdCancha(String(r.id_cancha));
  };

  const handleModificarAdmin = async (e: any) => {
    e.preventDefault();
    if (!reservaModificandoAdmin) return;

    const falla = validaReserva({
      fecha: modAdminFecha,
      hora: modAdminHora,
      duracion: modAdminDuracion,
    });
    if (falla) {
      alert(`❌ ${falla}`);
      return;
    }

    try {
      const r = await axios.put(`http://127.0.0.1:5000/api/admin/reservas/${reservaModificandoAdmin.id_reserva}/modificar-admin`, {
        id_cancha: parseInt(modAdminIdCancha),
        fecha_reserva: modAdminFecha,
        hora_inicio: modAdminHora,
        duracion: parseFloat(modAdminDuracion),
      });
      alert(`✅ ${r.data.mensaje}\nCancha: #${r.data.id_cancha} ${r.data.nueva_cancha}\nNuevo monto: Bs ${r.data.nuevo_monto}`);
      setReservaModificandoAdmin(null);
      cargarReservasAdmin();
    } catch (err: any) {
      alert(`❌ ${err.response?.data?.error || "Error al modificar."}`);
    }
  };

  // ---------- RESERVA PRESENCIAL ----------
  const abrirModalReservaPresencial = () => {
    setModalReservaPresencial(true);
    setPresIdCliente("");
    setPresIdCancha("");
    setPresFecha("");
    setPresHora("");
    setPresDuracion("1");
    setPresMetodoPago("efectivo");
    setBusquedaCliente("");
    setPresMensaje(null);
  };

  const handleReservaPresencial = async (e: any) => {
    e.preventDefault();
    setPresMensaje({ texto: "Procesando...", tipo: "info" });

    const fallaReserva = validaReserva({
      fecha: presFecha,
      hora: presHora,
      duracion: presDuracion,
    });
    if (fallaReserva) {
      setPresMensaje({ texto: `❌ ${fallaReserva}`, tipo: "error" });
      return;
    }
    if (textoVacio(presIdCliente)) {
      setPresMensaje({ texto: "❌ Selecciona el cliente.", tipo: "error" });
      return;
    }
    if (textoVacio(presIdCancha)) {
      setPresMensaje({ texto: "❌ Selecciona la cancha.", tipo: "error" });
      return;
    }

    try {
      const r = await axios.post("http://127.0.0.1:5000/api/empleado/reservas", {
        id_cancha: parseInt(presIdCancha),
        id_cliente: parseInt(presIdCliente),
        fecha_reserva: presFecha,
        hora_inicio: presHora,
        duracion: parseFloat(presDuracion),
        metodo_pago: presMetodoPago,
        id_empleado: usuario?.id_empleado || null,
      });
      const avisoLlegada = r.data.advertencia ? ` ⏱️ ${r.data.advertencia}` : "";
      setPresMensaje({
        texto: `✅ ${r.data.mensaje} Monto: Bs ${r.data.monto_total}. Estado: ${r.data.estado}.${avisoLlegada}`,
        tipo: "success",
      });
      cargarReservasAdmin();
      if (presMetodoPago === "qr" && r.data.id_pago) {
        try {
          const url = await pagosService.qrPago(r.data.id_pago);
          setQrPago({ url, idPago: r.data.id_pago, metodo: presMetodoPago });
        } catch {
          /* el pago y la reserva ya quedaron registrados */
        }
      }
    } catch (err: any) {
      setPresMensaje({
        texto: `❌ ${err.response?.data?.error || "Error al crear la reserva."}`,
        tipo: "error",
      });
    }
  };

  const clientesFiltrados = clientes.filter((c) => {
    const q = busquedaCliente.toLowerCase().trim();
    if (!q) return false;
    return c.nombre_completo.toLowerCase().includes(q) || c.ci.toLowerCase().includes(q);
  });

  // ---------- REGISTRAR CLIENTE ----------
  const abrirModalRegistrarCliente = () => {
    setModalRegistrarCliente(true);
    setRegNombre("");
    setRegApellido("");
    setRegCi("");
    setRegCelular("");
    setRegEmail("");
    setRegUsername("");
    setRegContrasena("");
    setRegMensaje(null);
  };

  const handleRegistrarCliente = async (e: any) => {
    e.preventDefault();
    setRegMensaje({ texto: "Procesando...", tipo: "info" });

    const falla = validarAltaCliente({
      nombre: regNombre,
      apellido: regApellido,
      ci: regCi,
      celular: regCelular,
      email: regEmail,
      username: regUsername,
      password: regContrasena,
    });
    if (falla) {
      setRegMensaje({ texto: `❌ ${falla}`, tipo: "error" });
      return;
    }

    try {
      const r = await axios.post("http://127.0.0.1:5000/api/admin/clientes", {
        nombre: regNombre.trim(),
        apellido: regApellido.trim(),
        ci: regCi.trim(),
        celular: regCelular.trim(),
        email: regEmail.trim(),
        username: regUsername.trim(),
        contrasena: regContrasena,
      });
      setRegMensaje({ texto: `✅ ${r.data.mensaje}`, tipo: "success" });
      cargarClientes();
      setTimeout(() => {
        setModalRegistrarCliente(false);
        setRegMensaje(null);
      }, 1800);
    } catch (err: any) {
      setRegMensaje({
        texto: `❌ ${err.response?.data?.error || "Error al registrar cliente."}`,
        tipo: "error",
      });
    }
  };

  // ---------- BLOQUEOS ----------
  const abrirModalBloqueo = () => {
    setModalBloqueo(true);
    setBloIdCancha("");
    setBloFechaInicio("");
    setBloFechaFin("");
    setBloHoraInicio("");
    setBloHoraFin("");
    setBloMotivo("");
    setBloMensaje(null);
  };

  const handleCrearBloqueo = async (e: any) => {
    e.preventDefault();
    if (!usuario?.id_administrador) {
      setBloMensaje({ texto: "❌ Solo el administrador puede crear bloqueos.", tipo: "error" });
      return;
    }
    setBloMensaje({ texto: "Procesando...", tipo: "info" });

    if (textoVacio(bloIdCancha)) {
      setBloMensaje({ texto: "❌ Selecciona la cancha.", tipo: "error" });
      return;
    }
    if (!rangoFechasValido(bloFechaInicio, bloFechaFin)) {
      setBloMensaje({
        texto: "❌ La fecha de fin debe ser igual o posterior a la de inicio.",
        tipo: "error",
      });
      return;
    }
    if (!horaFinPosterior(bloHoraInicio, bloHoraFin)) {
      setBloMensaje({
        texto: "❌ La hora de fin debe ser posterior a la de inicio.",
        tipo: "error",
      });
      return;
    }
    if (textoVacio(bloMotivo)) {
      setBloMensaje({ texto: "❌ Escribe el motivo del bloqueo.", tipo: "error" });
      return;
    }

    try {
      const r = await axios.post("http://127.0.0.1:5000/api/admin/bloqueos", {
        id_cancha: parseInt(bloIdCancha),
        id_administrador: usuario.id_administrador,
        fecha_inicio: bloFechaInicio,
        fecha_fin: bloFechaFin,
        hora_inicio: bloHoraInicio,
        hora_fin: bloHoraFin,
        motivo: bloMotivo,
      });
      setBloMensaje({ texto: `✅ ${r.data.mensaje}`, tipo: "success" });
      cargarBloqueos();
      setTimeout(() => {
        setModalBloqueo(false);
        setBloMensaje(null);
      }, 1500);
    } catch (err: any) {
      setBloMensaje({
        texto: `❌ ${err.response?.data?.error || "Error al crear bloqueo."}`,
        tipo: "error",
      });
    }
  };

  const handleEliminarBloqueo = async (id: number) => {
    if (!confirm("¿Seguro que deseas eliminar este bloqueo?")) return;
    try {
      await axios.delete(`http://127.0.0.1:5000/api/admin/bloqueos/${id}`);
      alert("✅ Bloqueo eliminado.");
      cargarBloqueos();
    } catch (err: any) {
      alert(`❌ ${err.response?.data?.error || "Error al eliminar."}`);
    }
  };

  // ---------- GESTIÓN CATEGORÍAS ----------
  const abrirModalCategoria = (cat?: Categoria) => {
    if (cat) {
      setCatEditando(cat);
      setCatFormNombre(cat.nombre);
      setCatFormDescripcion(cat.descripcion || "");
    } else {
      setCatEditando(null);
      setCatFormNombre("");
      setCatFormDescripcion("");
    }
    setCatMensaje(null);
    setModalCategoria(true);
  };

  const handleGuardarCategoria = async (e: any) => {
    e.preventDefault();
    setCatMensaje({ texto: "Guardando...", tipo: "info" });
    try {
      if (catEditando) {
        await axios.put(`http://127.0.0.1:5000/api/admin/categorias/${catEditando.id_categoria}`, {
          nombre: catFormNombre,
          descripcion: catFormDescripcion,
        });
        setCatMensaje({ texto: "✅ Categoría actualizada", tipo: "success" });
      } else {
        await axios.post("http://127.0.0.1:5000/api/admin/categorias", {
          nombre: catFormNombre,
          descripcion: catFormDescripcion,
        });
        setCatMensaje({ texto: "✅ Categoría creada", tipo: "success" });
      }
      cargarCategorias();
      setTimeout(() => {
        setModalCategoria(false);
        setCatMensaje(null);
      }, 1200);
    } catch (err: any) {
      setCatMensaje({
        texto: `❌ ${err.response?.data?.error || "Error."}`,
        tipo: "error",
      });
    }
  };

  const handleEliminarCategoria = async (id: number, nombre: string) => {
    if (!confirm(`¿Eliminar la categoría "${nombre}"?`)) return;
    try {
      await axios.delete(`http://127.0.0.1:5000/api/admin/categorias/${id}`);
      alert("✅ Categoría eliminada.");
      cargarCategorias();
    } catch (err: any) {
      alert(`❌ ${err.response?.data?.error || "Error."}`);
    }
  };

  // ============================================================
  // RENDER
  // ============================================================
  if (cargando) return <AppLayout title="Reservas"><div className="cargando">Cargando canchas...</div></AppLayout>;
  if (error) return <AppLayout title="Reservas"><div className="app-container"><p className="mensaje error">{error}</p></div></AppLayout>;

  return (
    <AppLayout title="Reservas">
      <div className="app-container">

      {/* ===================== VISTA: CLIENTE ===================== */}
      {esCliente && (
        <>
          {/* PESTAÑAS DEL CLIENTE */}
          <div style={{ display: "flex", gap: "10px", marginBottom: "20px", borderBottom: "1px solid var(--color-border)", paddingBottom: "10px" }}>
            <button
              onClick={() => setVistaCliente("canchas")}
              style={{
                padding: "10px 20px",
                background: vistaCliente === "canchas" ? "var(--primary)" : "transparent",
                color: vistaCliente === "canchas" ? "#fff" : "var(--color-text)",
                border: "none",
                borderRadius: "8px",
                cursor: "pointer",
                fontWeight: "bold",
                fontSize: "1rem",
                transition: "background 0.2s ease"
              }}
            >
              🏟️ Canchas Disponibles
            </button>
            <button
              onClick={() => setVistaCliente("historial")}
              style={{
                padding: "10px 20px",
                background: vistaCliente === "historial" ? "var(--primary)" : "transparent",
                color: vistaCliente === "historial" ? "#fff" : "var(--color-text)",
                border: "none",
                borderRadius: "8px",
                cursor: "pointer",
                fontWeight: "bold",
                fontSize: "1rem",
                transition: "background 0.2s ease"
              }}
            >
              📋 Mis Reservas y Pagos
            </button>
          </div>

          {/* CONTENIDO SEGÚN LA PESTAÑA */}
          {vistaCliente === "canchas" ? (
            <>
              <h2 className="section-title">Canchas Disponibles</h2>
              <div className="canchas-grid">
                {canchas.map((c) => {
                  const bloqueoActivo = bloqueos.find(
                    (b) => b.id_cancha === c.id && b.estado === 'activo'
                  );
                  const fueraServicio = c.estado === 'fuera_servicio';
                  const enMantenimiento = !!bloqueoActivo;

                  return (
                    <div 
                      key={c.id} 
                      className="cancha-card"
                      style={{ 
                        opacity: (fueraServicio || enMantenimiento) ? 0.7 : 1,
                        borderColor: enMantenimiento ? '#ff9800' : fueraServicio ? '#e63946' : undefined
                      }}
                    >
                      {c.imagen_url ? (
                        <img className="cancha-imagen" src={assetUrl(c.imagen_url)} alt={c.nombre} />
                      ) : (
                        <div className="cancha-imagen cancha-imagen-placeholder">🏟️</div>
                      )}
                      <div className="cancha-card-header">
                        <span className="cancha-id">#{c.id}</span>
                        <h3>{c.nombre}</h3>
                      </div>
                      <p className="deporte">⚽ {c.deporte} {c.techada && "• Techada"}</p>
                      {c.categoria && <p className="deporte">🏷️ {c.categoria}</p>}
                      {c.ubicacion && <p className="deporte">📍 {c.ubicacion}</p>}
                      {c.superficie && <p className="deporte">🏟️ {c.superficie}</p>}
                      <div className="precio">Bs {c.precio_hora} <span>/ hora</span></div>
                      
                      {enMantenimiento ? (
                        <div style={{
                          marginTop: '10px',
                          padding: '10px',
                          background: 'rgba(255, 152, 0, 0.15)',
                          border: '1px solid rgba(255, 152, 0, 0.4)',
                          borderRadius: '8px',
                          fontSize: '0.85rem',
                          color: '#ff9800'
                        }}>
                          <strong>🔒 {bloqueoActivo.motivo}</strong>
                          <br />
                          📅 Del <strong>{bloqueoActivo.fecha_inicio}</strong> al <strong>{bloqueoActivo.fecha_fin}</strong>
                          <br />
                          🕐 Horario: {bloqueoActivo.hora_inicio} - {bloqueoActivo.hora_fin}
                          <br />
                          <em style={{ fontSize: '0.8rem' }}>Disponible para reservar después del {bloqueoActivo.fecha_fin}</em>
                        </div>
                      ) : fueraServicio ? (
                        <span className="badge fuera_servicio">FUERA DE SERVICIO</span>
                      ) : (
                        <>
                          <span className="badge disponible">DISPONIBLE</span>
                          <button
                            type="button"
                            className="btn-primary"
                            style={{ width: "100%", marginTop: "12px" }}
                            onClick={() => abrirModalReserva(c.id)}
                          >
                            📅 Reservar
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <MisReservasPage />
          )}
        </>
      )}

      {/* ===================== VISTA: EMPLEADO ===================== */}
      {esEmpleado && (
        <>
          <h2 className="section-title">📋 Gestión de Reservas</h2>
          <div style={{ marginBottom: "15px", display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <button className="btn-primary" onClick={abrirModalReservaPresencial}>➕ Registrar Reserva Presencial</button>
            <button className="btn-success" onClick={abrirModalRegistrarCliente}>👤 Registrar Cliente Nuevo</button>
          </div>
          <div className="filtros">
            <input type="date" value={filtroFecha} onChange={(e) => setFiltroFecha(e.target.value)} style={{ maxWidth: "200px" }} />
            <select value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value)} style={{ maxWidth: "180px" }}>
              <option value="">Todos los estados</option>
              <option value="pendiente">Pendiente</option>
              <option value="confirmada">Confirmada</option>
              <option value="cancelada">Cancelada</option>
              <option value="completada">Completada</option>
              <option value="expirada">Expirada</option>
            </select>
            <button className="btn-secondary" onClick={() => { setFiltroFecha(""); setFiltroEstado(""); }}>Limpiar filtros</button>
          </div>
          {reservasAdmin.length === 0 ? (
            <div className="estado-vacio">No hay reservas que coincidan con los filtros.</div>
          ) : (
            <div className="tabla-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Cliente</th><th>Cancha</th><th>Fecha</th><th>Horario</th><th>Estado</th><th>Motivo</th><th style={{ textAlign: "center" }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {reservasAdmin.map((r) => (
                    <tr key={r.id_reserva}>
                      <td><strong>{r.cliente}</strong></td>
                      <td>#{r.id_cancha} {r.cancha}</td>
                      <td>{r.fecha}</td>
                      <td>{r.hora_inicio} - {r.hora_fin}</td>
                      <td><span className={`estado ${r.estado}`}>{r.estado}</span></td>
                      <td style={{ fontSize: "0.85rem", color: "var(--color-text-dim)", maxWidth: "200px" }}>{r.motivo_cancelacion || "—"}</td>
                      <td>
                        <div className="acciones">
                          {(r.estado === "pendiente" || r.estado === "confirmada") && (
                            <>
                              <button className="btn-warning btn-sm" onClick={() => abrirModalModificarAdmin(r)}>✏️ Modificar</button>
                              <button className="btn-danger btn-sm" onClick={() => { setReservaCancelandoAdmin(r); setMotivoCancelacion(""); }}>⚠️ Cancelar</button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* ===================== VISTA: ADMINISTRADOR ===================== */}
      {esAdmin && (
        <>
          <h2 className="section-title">📋 Gestión de Reservas</h2>
          <div style={{ marginBottom: "15px", display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <button className="btn-primary" onClick={abrirModalReservaPresencial}>➕ Reserva Presencial</button>
            <button className="btn-success" onClick={abrirModalRegistrarCliente}>👤 Registrar Cliente</button>
            <button className="btn-warning" onClick={abrirModalBloqueo}>🔒 Bloquear Cancha</button>
            <button className={verGestionCategorias ? "btn-secondary" : "btn-primary"} onClick={() => setVerGestionCategorias(!verGestionCategorias)} style={{ background: verGestionCategorias ? "#6b7280" : "#0F7F82" }}>
              🏷️ {verGestionCategorias ? "Ocultar Categorías" : "Categorías"}
            </button>
          </div>

          <div className="filtros">
            <input type="date" value={filtroFecha} onChange={(e) => setFiltroFecha(e.target.value)} style={{ maxWidth: "200px" }} />
            <select value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value)} style={{ maxWidth: "180px" }}>
              <option value="">Todos los estados</option>
              <option value="pendiente">Pendiente</option>
              <option value="confirmada">Confirmada</option>
              <option value="cancelada">Cancelada</option>
              <option value="completada">Completada</option>
              <option value="expirada">Expirada</option>
            </select>
            <button className="btn-secondary" onClick={() => { setFiltroFecha(""); setFiltroEstado(""); }}>Limpiar filtros</button>
          </div>

          {reservasAdmin.length === 0 ? (
            <div className="estado-vacio">No hay reservas que coincidan con los filtros.</div>
          ) : (
            <div className="tabla-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Cliente</th><th>Cancha</th><th>Fecha</th><th>Horario</th><th>Estado</th><th>Motivo</th><th style={{ textAlign: "center" }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {reservasAdmin.map((r) => (
                    <tr key={r.id_reserva}>
                      <td><strong>{r.cliente}</strong></td>
                      <td>#{r.id_cancha} {r.cancha}</td>
                      <td>{r.fecha}</td>
                      <td>{r.hora_inicio} - {r.hora_fin}</td>
                      <td><span className={`estado ${r.estado}`}>{r.estado}</span></td>
                      <td style={{ fontSize: "0.85rem", color: "var(--color-text-dim)", maxWidth: "200px" }}>{r.motivo_cancelacion || "—"}</td>
                      <td>
                        <div className="acciones">
                          {(r.estado === "pendiente" || r.estado === "confirmada") && (
                            <>
                              <button className="btn-warning btn-sm" onClick={() => abrirModalModificarAdmin(r)}>✏️ Modificar</button>
                              <button className="btn-danger btn-sm" onClick={() => { setReservaCancelandoAdmin(r); setMotivoCancelacion(""); }}>⚠️ Cancelar</button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* GESTIÓN DE CATEGORÍAS */}
          {verGestionCategorias && (
            <div ref={gestionCategoriasRef}>
              <hr className="divider" />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "15px" }}>
                <h2 className="section-title" style={{ marginBottom: 0 }}>🏷️ Gestión de Categorías</h2>
                <button className="btn-primary" onClick={() => abrirModalCategoria()}>➕ Nueva Categoría</button>
              </div>
              <div className="tabla-wrapper">
                <table>
                  <thead>
                    <tr><th>ID</th><th>Nombre</th><th>Descripción</th><th style={{ textAlign: "center" }}>Acciones</th></tr>
                  </thead>
                  <tbody>
                    {categorias.map((c) => (
                      <tr key={c.id_categoria}>
                        <td><strong style={{ color: "var(--color-primary)" }}>#{c.id_categoria}</strong></td>
                        <td><strong>{c.nombre}</strong></td>
                        <td style={{ fontSize: "0.9rem" }}>{c.descripcion || "—"}</td>
                        <td>
                          <div className="acciones">
                            <button className="btn-warning btn-sm" onClick={() => abrirModalCategoria(c)}>✏️</button>
                            <button className="btn-danger btn-sm" onClick={() => handleEliminarCategoria(c.id_categoria, c.nombre)}>🗑️</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* BLOQUEOS */}
          <div ref={bloqueosRef}>
            <hr className="divider" />
            <h2 className="section-title">🔒 Canchas Bloqueadas / No Disponibles</h2>

            <h3 style={{ marginBottom: "10px", color: "var(--color-text-dim)", fontSize: "1rem" }}>
              📅 Bloqueos programados
            </h3>
            {bloqueos.length === 0 ? (
              <div className="estado-vacio">No hay bloqueos programados.</div>
            ) : (
              <div className="tabla-wrapper">
                <table>
                  <thead>
                    <tr>
                      <th>Cancha</th>
                      <th>Desde</th>
                      <th>Hasta</th>
                      <th>Horario</th>
                      <th>Motivo</th>
                      <th style={{ textAlign: "center" }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bloqueos.map((b) => (
                      <tr key={b.id_bloqueo}>
                        <td><strong>#{b.id_cancha} {b.cancha}</strong></td>
                        <td>{b.fecha_inicio}</td>
                        <td>{b.fecha_fin}</td>
                        <td>{b.hora_inicio} - {b.hora_fin}</td>
                        <td style={{ fontSize: "0.85rem", maxWidth: "250px" }}>{b.motivo}</td>
                        <td>
                          <div className="acciones">
                            <button className="btn-danger btn-sm" onClick={() => handleEliminarBloqueo(b.id_bloqueo)}>🗑️</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <h3 style={{ marginTop: "25px", marginBottom: "10px", color: "var(--color-text-dim)", fontSize: "1rem" }}>
              🚧 Canchas en mantenimiento o fuera de servicio
            </h3>
            {canchas.filter(c => c.estado !== 'disponible').length === 0 ? (
              <div className="estado-vacio">Todas las canchas están disponibles.</div>
            ) : (
              <div className="tabla-wrapper">
                <table>
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Cancha</th>
                      <th>Deporte</th>
                      <th>Estado</th>
                      <th style={{ textAlign: "center" }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {canchas.filter(c => c.estado !== 'disponible').map((c) => (
                      <tr key={c.id}>
                        <td><strong style={{ color: "var(--color-primary)" }}>#{c.id}</strong></td>
                        <td><strong>{c.nombre}</strong></td>
                        <td>{c.deporte}</td>
                        <td>
                          <span className={`badge ${c.estado}`}>{c.estado}</span>
                        </td>
                        <td>
                          {esAdmin ? (
                            <div className="acciones">
                              <button
                                className="btn-warning btn-sm"
                                onClick={() => navigate("/admin/canchas")}
                                title="Gestionar esta cancha"
                              >
                                ✏️ Gestionar
                              </button>
                            </div>
                          ) : (
                            <span style={{ color: "var(--color-text-dim)" }}>—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* ===================== MODALES ===================== */}

      {/* MODAL: HACER RESERVA */}
      {esCliente && modalReserva && (
        <div className="modal-overlay" onClick={cerrarModalReserva}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "520px" }}>
            <h3>📅 Hacer una Reserva</h3>
            <form onSubmit={handleReserva}>
              <div className="form-group">
                <label>Cancha</label>
                <select
                  value={idCancha}
                  onChange={(e) => {
                    setIdCancha(e.target.value);
                    setHora("");
                  }}
                  required
                >
                  <option value="">Seleccione una cancha</option>
                  {canchas
                    .filter(c => c.estado === 'disponible')
                    .map((c) => {
                      const bloqueoActivo = bloqueos.find(
                        (b) => b.id_cancha === c.id && b.estado === 'activo'
                      );
                      return (
                        <option key={c.id} value={c.id}>
                          #{c.id} - {c.nombre} - Bs {c.precio_hora}/h
                          {bloqueoActivo ? ` (🔒 ${bloqueoActivo.motivo} hasta ${bloqueoActivo.fecha_fin})` : ''}
                        </option>
                      );
                    })}
                </select>
              </div>
              <div className="form-group">
                <label>Fecha</label>
                <input
                  type="date"
                  value={fecha}
                  onChange={(e) => {
                    setFecha(e.target.value);
                    setHora("");
                  }}
                  required
                  min={rangoFechaReserva().min}
                  max={rangoFechaReserva().max}
                  title={`Entre hoy y ${DIAS_MAX_ANTICIPACION} días de anticipación.`}
                />
              </div>

              {fecha && (
                <div className="form-group">
                  <label>Horarios para el {fecha}</label>
                  {!idCancha ? (
                    <small className="hora-hint">Selecciona una cancha para ver sus horarios.</small>
                  ) : cargandoSlots ? (
                    <small className="hora-hint">Cargando horarios...</small>
                  ) : slots.length === 0 ? (
                    <small className="hora-hint">No hay horarios configurados para esta fecha.</small>
                  ) : (
                    <div className="slots-grid">
                      {slots.map((s) => {
                        const estado = estadoDeSlot(s);
                        return (
                          <button
                            key={s.hora_inicio}
                            type="button"
                            className={`slot ${estado} ${hora === s.hora_inicio ? "sel" : ""}`}
                            disabled={!s.disponible}
                            title={s.motivo || `Libre · ${bs(s.monto_estimado ?? 0)}`}
                            onClick={() => setHora(s.hora_inicio)}
                          >
                            {s.hora_inicio}
                            <span className="slot-sub">{etiquetaDeSlot(s)}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <small className="hora-hint">
                    Solo se pueden elegir los libres. Los ocupados, bloqueados o ya
                    expirados aparecen deshabilitados.
                  </small>
                </div>
              )}

              <div className="form-group">
                <label>Hora de inicio</label>
                <input
                  type="time"
                  value={hora}
                  onChange={(e) => setHora(e.target.value)}
                  min="06:00"
                  max="23:00"
                  required
                />
                <small className="hora-hint">🕐 Horario de atención: 06:00 a 23:00</small>
                {avisoLlegadaReserva && (
                  <small className="hora-hint" style={{ color: "var(--color-warning)" }}>
                    ⏱️ Este horario ya comenzó hace {Math.floor(minutosTardeReserva)} min.
                    Todavía puedes reservarlo hasta {MINUTOS_TOLERANCIA_LLEGADA} min después
                    del inicio.
                  </small>
                )}
              </div>
              <div className="form-group">
                <label>Duración (horas)</label>
                <input type="number" step="0.5" min="1" max="4" value={duracion} onChange={(e) => setDuracion(e.target.value)} required />
                <div className="quick-selects">
                  {DURACIONES_COMUNES.map((d) => (
                    <button key={d} type="button" onClick={() => setDuracion(String(d))}>{d}h</button>
                  ))}
                </div>
              </div>

              {canchaSeleccionada && duracionNum > 0 && (
                <div className="monto-total">
                  <span>Total estimado por {duracionNum} h</span>
                  <strong>{bs(montoEstimado)}</strong>
                </div>
              )}

              {fecha && hora && (
                <div className="form-group">
                  <label>Pago</label>
                  <div className="pago-qr-auto">📱 QR — método automático</div>
                  <small className="hint">
                    Los clientes solo pueden pagar con QR, por eso no hay que elegir
                    otro método. Al confirmar la reserva se genera el código para
                    escanear. Tenés 15 minutos para completar el pago o la reserva expira.
                  </small>
                </div>
              )}
              {mensajeReserva && (
                <div className={`mensaje ${mensajeReserva.tipo}`}>
                  {mensajeReserva.texto}
                </div>
              )}
              <div className="modal-actions">
                <button type="submit" className="btn-primary">Reservar y generar QR</button>
                <button type="button" className="btn-secondary" onClick={cerrarModalReserva}>Cerrar</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: PAGAR */}
      {esCliente && reservaPagando && (
        <div className="modal-overlay" onClick={() => setReservaPagando(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>💳 Pagar Reserva #{reservaPagando.id_reserva}</h3>
            <div className="modal-info">
              <div><strong>Cancha:</strong> #{reservaPagando.id_cancha} {reservaPagando.cancha}</div>
              <div><strong>Fecha:</strong> {reservaPagando.fecha}</div>
              <div><strong>Horario:</strong> {reservaPagando.hora_inicio} - {reservaPagando.hora_fin}</div>
            </div>
            <form onSubmit={handlePagar}>
              <div className="form-group">
                <label>Pago</label>
                <div className="pago-qr-auto">📱 QR — método automático</div>
                <small className="hint">
                  Al confirmar se genera el código QR para escanear.
                </small>
              </div>
              <div className="modal-actions">
                <button type="submit" className="btn-success">Confirmar pago y ver QR</button>
                <button type="button" className="btn-secondary" onClick={() => setReservaPagando(null)}>Cancelar</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: QR DE PAGO */}
      {qrPago && (
        <div className="modal-overlay" onClick={() => setQrPago(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ textAlign: "center" }}>
            <h3>📱 QR de pago</h3>
            <p className="hint">
              Escanea este código para completar el pago con {qrPago.metodo}. Tu pago
              quedará pendiente hasta que el personal lo valide.
            </p>
            <img
              src={qrPago.url}
              alt={`QR del pago #${qrPago.idPago}`}
              style={{
                width: "260px",
                height: "260px",
                margin: "12px auto",
                display: "block",
                background: "#fff",
                borderRadius: "12px",
                padding: "8px",
              }}
            />
            <div className="modal-actions" style={{ justifyContent: "center" }}>
              <a
                className="btn-secondary"
                href={qrPago.url}
                download={`qr-pago-${qrPago.idPago}.png`}
              >
                Descargar QR
              </a>
              <button type="button" className="btn-secondary" onClick={() => setQrPago(null)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CANCELAR ADMIN */}
      {esStaff && reservaCancelandoAdmin && (
        <div className="modal-overlay" onClick={() => setReservaCancelandoAdmin(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>⚠️ Cancelar Reserva #{reservaCancelandoAdmin.id_reserva}</h3>
            <div className="modal-info">
              <div><strong>Cliente:</strong> {reservaCancelandoAdmin.cliente}</div>
              <div><strong>Cancha:</strong> #{reservaCancelandoAdmin.id_cancha} {reservaCancelandoAdmin.cancha}</div>
              <div><strong>Fecha:</strong> {reservaCancelandoAdmin.fecha}</div>
              <div><strong>Horario:</strong> {reservaCancelandoAdmin.hora_inicio} - {reservaCancelandoAdmin.hora_fin}</div>
            </div>
            <form onSubmit={handleCancelarAdmin}>
              <div className="form-group">
                <label>Motivo (fuerza mayor)</label>
                <textarea value={motivoCancelacion} onChange={(e) => setMotivoCancelacion(e.target.value)} placeholder="Ej: Daños en la cancha..." required
                  style={{ background: "var(--color-bg-elevated)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "10px 12px", color: "var(--color-text)", fontFamily: "inherit", fontSize: "0.95rem", minHeight: "80px", resize: "vertical" }}
                />
              </div>
              <div className="modal-actions">
                <button type="submit" className="btn-danger">Confirmar cancelación</button>
                <button type="button" className="btn-secondary" onClick={() => setReservaCancelandoAdmin(null)}>Cerrar</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: MODIFICAR RESERVA (Admin/Empleado) */}
      {esStaff && reservaModificandoAdmin && (
        <div className="modal-overlay" onClick={() => setReservaModificandoAdmin(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "550px" }}>
            <h3>✏️ Modificar Reserva #{reservaModificandoAdmin.id_reserva}</h3>
            <div className="modal-info">
              <div><strong>Cliente:</strong> {reservaModificandoAdmin.cliente}</div>
              <div><strong>Cancha actual:</strong> #{reservaModificandoAdmin.id_cancha} {reservaModificandoAdmin.cancha}</div>
              <div><strong>Fecha actual:</strong> {reservaModificandoAdmin.fecha}</div>
              <div><strong>Horario actual:</strong> {reservaModificandoAdmin.hora_inicio} - {reservaModificandoAdmin.hora_fin}</div>
            </div>
            <form onSubmit={handleModificarAdmin}>
              <div className="form-group">
                <label>Cancha</label>
                <select value={modAdminIdCancha} onChange={(e) => setModAdminIdCancha(e.target.value)} required>
                  <option value="">Seleccione una cancha</option>
                  {canchas
                    .filter(c => c.estado === 'disponible')
                    .map((c) => <option key={c.id} value={c.id}>#{c.id} - {c.nombre} - Bs {c.precio_hora}/h</option>)}
                </select>
                {modAdminIdCancha && (() => {
                  const mc = canchas.find((x) => x.id === parseInt(modAdminIdCancha));
                  if (!mc?.imagen_url) return null;
                  return (
                    <img className="cancha-imagen-preview"
                      src={assetUrl(mc.imagen_url)}
                      alt={mc.nombre}
                      style={{ marginTop: "10px", width: "100%", height: "140px", objectFit: "cover", borderRadius: "8px", border: "1px solid var(--color-border)" }}
                    />
                  );
                })()}
              </div>
              <div className="form-group">
                <label>Nueva fecha</label>
                <input type="date" value={modAdminFecha} onChange={(e) => setModAdminFecha(e.target.value)} required min={rangoFechaReserva().min} max={rangoFechaReserva().max} title={`Entre hoy y ${DIAS_MAX_ANTICIPACION} días de anticipación.`} />
              </div>
              <div className="form-group">
                <label>Nueva hora de inicio</label>
                <input type="time" value={modAdminHora} onChange={(e) => setModAdminHora(e.target.value)} min="06:00" max="23:00" required />
                <small className="hora-hint">🕐 Horario: 06:00 a 23:00</small>
                {avisoLlegadaModAdmin && (
                  <small className="hora-hint" style={{ color: "var(--color-warning)" }}>
                    ⏱️ Este horario ya comenzó hace {Math.floor(minutosTardeModAdmin)} min.
                    Se puede reservar hasta {MINUTOS_TOLERANCIA_LLEGADA} min después del
                    inicio.
                  </small>
                )}
              </div>
              <div className="form-group">
                <label>Nueva duración (h)</label>
                <input type="number" step="0.5" min="1" max="4" value={modAdminDuracion} onChange={(e) => setModAdminDuracion(e.target.value)} required />
                <div className="quick-selects">
                  {DURACIONES_COMUNES.map((d) => <button key={d} type="button" onClick={() => setModAdminDuracion(String(d))}>{d}h</button>)}
                </div>
              </div>
              <div className="modal-actions">
                <button type="submit" className="btn-success">Guardar cambios</button>
                <button type="button" className="btn-secondary" onClick={() => setReservaModificandoAdmin(null)}>Cancelar</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RESERVA PRESENCIAL */}
      {esStaff && modalReservaPresencial && (
        <div className="modal-overlay" onClick={() => setModalReservaPresencial(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "600px" }}>
            <h3>➕ Registrar Reserva Presencial</h3>
            <form onSubmit={handleReservaPresencial}>
              <div className="form-group">
                <label>Buscar cliente (nombre o CI)</label>
                <input type="text" value={busquedaCliente} onChange={(e) => setBusquedaCliente(e.target.value)} placeholder="Escriba nombre o CI..." />
                <div className="quick-selects" style={{ marginTop: "5px" }}>
                  <button type="button" onClick={() => { setModalReservaPresencial(false); abrirModalRegistrarCliente(); }}>👤 Cliente nuevo (sin cuenta)</button>
                </div>
              </div>
              {busquedaCliente.trim() !== "" && (
                <div style={{ maxHeight: "150px", overflowY: "auto", background: "var(--color-bg-elevated)", borderRadius: "8px", border: "1px solid var(--color-border)", marginBottom: "15px" }}>
                  {clientesFiltrados.length === 0 ? (
                    <p style={{ padding: "10px", color: "var(--color-text-dim)", fontSize: "0.9rem" }}>No se encontraron clientes.</p>
                  ) : (
                    clientesFiltrados.map((c) => (
                      <div key={c.id_cliente} onClick={() => { setPresIdCliente(String(c.id_cliente)); setBusquedaCliente(`${c.nombre_completo} (CI: ${c.ci})`); }}
                        style={{ padding: "10px 12px", cursor: "pointer", borderBottom: "1px solid var(--color-border)", fontSize: "0.9rem" }}>
                        <strong>{c.nombre_completo}</strong> — CI: {c.ci}
                      </div>
                    ))
                  )}
                </div>
              )}
              {presIdCliente && <div style={{ marginBottom: "15px", fontSize: "0.85rem", color: "var(--color-success)" }}>✓ Cliente seleccionado (ID: {presIdCliente})</div>}
              <div className="form-group">
                <label>Cancha</label>
                <select
                  value={presIdCancha}
                  onChange={(e) => {
                    setPresIdCancha(e.target.value);
                    setPresHora("");
                  }}
                  required
                >
                  <option value="">Seleccione una cancha</option>
                  {canchas
                    .filter(c => c.estado === 'disponible')
                    .map((c) => <option key={c.id} value={c.id}>#{c.id} - {c.nombre} - Bs {c.precio_hora}/h</option>)}
                </select>
                {presIdCancha && (() => {
                  const pc = canchas.find((x) => x.id === parseInt(presIdCancha));
                  if (!pc?.imagen_url) return null;
                  return (
                    <img className="cancha-imagen-preview"
                      src={assetUrl(pc.imagen_url)}
                      alt={pc.nombre}
                      style={{ marginTop: "10px", width: "100%", height: "140px", objectFit: "cover", borderRadius: "8px", border: "1px solid var(--color-border)" }}
                    />
                  );
                })()}
              </div>
              <div className="form-group">
                <label>Fecha</label>
                <input
                  type="date"
                  value={presFecha}
                  onChange={(e) => {
                    setPresFecha(e.target.value);
                    setPresHora("");
                  }}
                  required
                  min={rangoFechaReserva().min}
                  max={rangoFechaReserva().max}
                  title={`Entre hoy y ${DIAS_MAX_ANTICIPACION} días de anticipación.`}
                />
              </div>

              {presFecha && (
                <div className="form-group">
                  <label>Horarios para el {presFecha}</label>
                  {!presIdCancha ? (
                    <small className="hora-hint">Selecciona una cancha para ver sus horarios.</small>
                  ) : cargandoSlotsPres ? (
                    <small className="hora-hint">Cargando horarios...</small>
                  ) : slotsPres.length === 0 ? (
                    <small className="hora-hint">No hay horarios configurados para esta fecha.</small>
                  ) : (
                    <div className="slots-grid">
                      {slotsPres.map((s) => {
                        const estado = estadoDeSlot(s);
                        return (
                          <button
                            key={s.hora_inicio}
                            type="button"
                            className={`slot ${estado} ${presHora === s.hora_inicio ? "sel" : ""}`}
                            disabled={!s.disponible}
                            title={s.motivo || `Libre · ${bs(s.monto_estimado ?? 0)}`}
                            onClick={() => setPresHora(s.hora_inicio)}
                          >
                            {s.hora_inicio}
                            <span className="slot-sub">{etiquetaDeSlot(s)}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <small className="hora-hint">
                    Solo se pueden elegir los libres. Los ocupados, bloqueados o ya
                    expirados aparecen deshabilitados.
                  </small>
                </div>
              )}

              <div className="form-group">
                <label>Hora de inicio</label>
                <input type="time" value={presHora} onChange={(e) => setPresHora(e.target.value)} min="06:00" max="23:00" required />
                <small className="hora-hint">🕐 Horario: 06:00 a 23:00</small>
                {avisoLlegadaPresencial && (
                  <small className="hora-hint" style={{ color: "var(--color-warning)" }}>
                    ⏱️ Este horario ya comenzó hace {Math.floor(minutosTardePresencial)} min.
                    Se puede reservar hasta {MINUTOS_TOLERANCIA_LLEGADA} min después del
                    inicio.
                  </small>
                )}
              </div>
              <div className="form-group">
                <label>Duración (h)</label>
                <input type="number" step="0.5" min="1" max="4" value={presDuracion} onChange={(e) => setPresDuracion(e.target.value)} required />
                <div className="quick-selects">
                  {DURACIONES_COMUNES.map((d) => <button key={d} type="button" onClick={() => setPresDuracion(String(d))}>{d}h</button>)}
                </div>
              </div>

              {presCanchaSeleccionada && presDuracionNum > 0 && (
                <div className="monto-total">
                  <span>Total estimado por {presDuracionNum} h</span>
                  <strong>{bs(presMontoEstimado)}</strong>
                </div>
              )}
              <div className="form-group">
                <label>Método de pago</label>
                <select value={presMetodoPago} onChange={(e) => setPresMetodoPago(e.target.value)} required>
                  <option value="efectivo">💵 Efectivo</option>
                  <option value="qr">📱 QR</option>
                </select>
              </div>
              <div className="modal-actions">
                <button type="submit" className="btn-success" disabled={!presIdCliente}>Confirmar y Cobrar</button>
                <button type="button" className="btn-secondary" onClick={() => setModalReservaPresencial(false)}>Cerrar</button>
              </div>
            </form>
            {presMensaje && <div className={`mensaje ${presMensaje.tipo}`}>{presMensaje.texto}</div>}
          </div>
        </div>
      )}

      {/* MODAL: REGISTRAR CLIENTE NUEVO */}
      {esStaff && modalRegistrarCliente && (
        <div className="modal-overlay" onClick={() => setModalRegistrarCliente(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "550px" }}>
            <h3>👤 Registrar Cliente Nuevo</h3>
            <p style={{ fontSize: "0.85rem", color: "var(--color-text-dim)", marginBottom: "15px" }}>El cliente podrá iniciar sesión con el usuario y contraseña que le asignes.</p>
            <form onSubmit={handleRegistrarCliente}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <div className="form-group"><label>Nombre *</label><input type="text" value={regNombre} onChange={(e) => setRegNombre(e.target.value)} required minLength={2} maxLength={60} /></div>
                <div className="form-group"><label>Apellido *</label><input type="text" value={regApellido} onChange={(e) => setRegApellido(e.target.value)} required minLength={2} maxLength={60} /></div>
              </div>
              <div className="form-group"><label>CI *</label><input type="text" value={regCi} onChange={(e) => setRegCi(soloDigitos(e.target.value))} required inputMode="numeric" pattern="[0-9]{4,10}" maxLength={10} title="Entre 4 y 10 dígitos, sin letras." /></div>
              <div className="form-group"><label>Celular</label><input type="tel" value={regCelular} onChange={(e) => setRegCelular(soloDigitosCelular(e.target.value))} inputMode="tel" pattern="\+?[0-9]{7,15}" maxLength={16} title="Entre 7 y 15 dígitos, con prefijo internacional opcional." /></div>
              <div className="form-group"><label>Email</label><input type="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} maxLength={120} /></div>
              <hr style={{ border: "none", borderTop: "1px solid var(--color-border)", margin: "15px 0" }} />
              <div className="form-group"><label>Usuario *</label><input type="text" value={regUsername} onChange={(e) => setRegUsername(e.target.value)} required minLength={4} maxLength={30} pattern="[A-Za-z0-9._\-]{4,30}" title="Entre 4 y 30 caracteres: letras, números, punto, guion o guion bajo." /></div>
              <div className="form-group">
                <label>Contraseña *</label>
                <CampoContrasena autoComplete="new-password" value={regContrasena} onChange={(e: ChangeEvent<HTMLInputElement>) => setRegContrasena(e.target.value)} required minLength={8} maxLength={128} />
                <small className="hint">{REQUISITOS_PASSWORD}</small>
              </div>
              <div className="modal-actions">
                <button type="submit" className="btn-success">Registrar Cliente</button>
                <button type="button" className="btn-secondary" onClick={() => setModalRegistrarCliente(false)}>Cerrar</button>
              </div>
            </form>
            {regMensaje && <div className={`mensaje ${regMensaje.tipo}`}>{regMensaje.texto}</div>}
          </div>
        </div>
      )}

      {/* MODAL: CREAR BLOQUEO */}
      {esAdmin && modalBloqueo && (
        <div className="modal-overlay" onClick={() => setModalBloqueo(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>🔒 Bloquear Cancha</h3>
            <form onSubmit={handleCrearBloqueo}>
              <div className="form-group">
                <label>Cancha</label>
                <select value={bloIdCancha} onChange={(e) => setBloIdCancha(e.target.value)} required>
                  <option value="">Seleccione una cancha</option>
                  {canchas.map((c) => <option key={c.id} value={c.id}>#{c.id} - {c.nombre}</option>)}
                </select>
              </div>
              <div className="form-group"><label>Fecha de inicio</label><input type="date" value={bloFechaInicio} onChange={(e) => { setBloFechaInicio(e.target.value); if (!bloFechaFin) setBloFechaFin(e.target.value); }} required /></div>
              <div className="form-group"><label>Fecha de fin</label><input type="date" value={bloFechaFin} min={bloFechaInicio || undefined} onChange={(e) => setBloFechaFin(e.target.value)} required /></div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <div className="form-group"><label>Hora inicio</label><input type="time" value={bloHoraInicio} onChange={(e) => setBloHoraInicio(e.target.value)} min={HORA_ATENCION_MIN} max={HORA_ATENCION_MAX} required /></div>
                <div className="form-group"><label>Hora fin</label><input type="time" value={bloHoraFin} min={bloHoraInicio || HORA_ATENCION_MIN} max={HORA_ATENCION_MAX} onChange={(e) => setBloHoraFin(e.target.value)} required /></div>
              </div>
              <small className="hora-hint">🕐 Horario permitido: 06:00 a 23:00</small>
              <div className="form-group" style={{ marginTop: "10px" }}>
                <label>Motivo del bloqueo</label>
                <textarea value={bloMotivo} onChange={(e) => setBloMotivo(e.target.value)} placeholder="Ej: Mantenimiento del césped..." required
                  style={{ background: "var(--color-bg-elevated)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "10px 12px", color: "var(--color-text)", fontFamily: "inherit", fontSize: "0.95rem", minHeight: "70px", resize: "vertical" }}
                />
              </div>
              <div className="modal-actions">
                <button type="submit" className="btn-warning">Confirmar bloqueo</button>
                <button type="button" className="btn-secondary" onClick={() => setModalBloqueo(false)}>Cancelar</button>
              </div>
            </form>
            {bloMensaje && <div className={`mensaje ${bloMensaje.tipo}`}>{bloMensaje.texto}</div>}
          </div>
        </div>
      )}

      {/* MODAL: CREAR/EDITAR CATEGORÍA */}
      {esAdmin && modalCategoria && (
        <div className="modal-overlay" onClick={() => setModalCategoria(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{catEditando ? "✏️ Editar Categoría" : "➕ Nueva Categoría"}</h3>
            <form onSubmit={handleGuardarCategoria}>
              <div className="form-group">
                <label>Nombre *</label>
                <input type="text" value={catFormNombre} onChange={(e) => setCatFormNombre(e.target.value)} required minLength={2} maxLength={60} />
                <div className="quick-selects">
                  {["Fútbol", "Básquet", "Vóley", "Tenis"].map((n) => <button key={n} type="button" onClick={() => setCatFormNombre(n)}>{n}</button>)}
                </div>
              </div>
              <div className="form-group">
                <label>Descripción</label>
                <textarea value={catFormDescripcion} onChange={(e) => setCatFormDescripcion(e.target.value)} placeholder="Descripción de la categoría..."
                  style={{ background: "var(--color-bg-elevated)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "10px 12px", color: "var(--color-text)", fontFamily: "inherit", fontSize: "0.95rem", minHeight: "70px", resize: "vertical" }}
                />
              </div>
              <div className="modal-actions">
                <button type="submit" className="btn-success">Guardar</button>
                <button type="button" className="btn-secondary" onClick={() => setModalCategoria(false)}>Cancelar</button>
              </div>
            </form>
            {catMensaje && <div className={`mensaje ${catMensaje.tipo}`}>{catMensaje.texto}</div>}
          </div>
        </div>
      )}
      </div>
    </AppLayout>
  );
}

export default ReservasPage;