from flask import Blueprint, render_template, jsonify
from extensions import db
from sqlalchemy import text

reports_bp = Blueprint('reports', __name__, url_prefix='/admin/reportes')

@reports_bp.route('/')
def index():
    """Renderiza la plantilla HTML principal."""
    return render_template('reportes_notificaciones.html')

@reports_bp.route('/api/kpis', methods=['GET'])
def get_kpis():
    """Obtiene los indicadores clave (KPIs) usando las tablas existentes."""
    # Total de Ingresos pagados
    ingresos = db.session.execute(text("""
        SELECT COALESCE(SUM(monto), 0) AS total 
        FROM pago 
        WHERE LOWER(estado_pago) = 'pagado'
    """)).fetchone().total

    # Cantidad total de reservas registradas
    total_reservas = db.session.execute(text("""
        SELECT COUNT(*) AS total 
        FROM reserva 
        WHERE LOWER(estado_reserva) <> 'cancelada'
    """)).fetchone().total

    # Cancha más reservada
    cancha_popular = db.session.execute(text("""
        SELECT c.nombre_cancha, COUNT(r.id_reserva) AS total
        FROM reserva r
        JOIN cancha c ON r.id_cancha = c.id_cancha
        WHERE LOWER(r.estado_reserva) <> 'cancelada'
        GROUP BY c.nombre_cancha
        ORDER BY total DESC
        LIMIT 1
    """)).fetchone()

    nombre_cancha = cancha_popular.nombre_cancha if cancha_popular else "N/A"

    return jsonify({
        'ingresos_totales': float(ingresos),
        'total_reservas': total_reservas,
        'cancha_popular': nombre_cancha
    })

@reports_bp.route('/api/ingresos-mensuales', methods=['GET'])
def get_ingresos_mensuales():
    """Muestra la evolución de ingresos agrupada por mes."""
    query = text("""
        SELECT TO_CHAR(fecha_pago, 'YYYY-MM') AS mes, SUM(monto) AS total
        FROM pago
        WHERE LOWER(estado_pago) = 'pagado'
        GROUP BY mes
        ORDER BY mes ASC
        LIMIT 12;
    """)
    results = db.session.execute(query).fetchall()
    
    labels = [row.mes for row in results]
    data = [float(row.total) for row in results]

    return jsonify({'labels': labels, 'data': data})

@reports_bp.route('/api/reservas-por-deporte', methods=['GET'])
def get_reservas_por_deporte():
    """Distribución de reservas agrupadas por deporte."""
    query = text("""
        SELECT c.tipo_deporte, COUNT(r.id_reserva) AS total
        FROM reserva r
        JOIN cancha c ON r.id_cancha = c.id_cancha
        WHERE LOWER(r.estado_reserva) <> 'cancelada'
        GROUP BY c.tipo_deporte;
    """)
    results = db.session.execute(query).fetchall()

    labels = [row.tipo_deporte for row in results]
    data = [row.total for row in results]

    return jsonify({'labels': labels, 'data': data})

@reports_bp.route('/api/notificaciones-dinamicas', methods=['GET'])
def get_notificaciones_dinamicas():
    """Genera notificaciones dinámicas en tiempo real sin modificar la base de datos."""
    notificaciones = []

    # 1. Alerta de pagos pendientes o no completados
    pagos_pendientes = db.session.execute(text("""
        SELECT p.id_pago, p.monto, p.metodo_pago, r.fecha_reserva
        FROM pago p
        JOIN reserva r ON p.id_reserva = r.id_reserva
        WHERE LOWER(p.estado_pago) <> 'pagado'
        ORDER BY p.fecha_pago DESC
        LIMIT 5;
    """)).fetchall()

    for p in pagos_pendientes:
        notificaciones.append({
            'titulo': 'Pago Pendiente Detectado',
            'mensaje': f'El pago #{p.id_pago} de ${p.monto:.2f} ({p.metodo_pago}) de la reserva del {p.fecha_reserva} sigue pendiente.',
            'tipo': 'warning',
            'icono': 'bi-exclamation-triangle-fill'
        })

    # 2. Últimas reservas registradas
    reservas_recientes = db.session.execute(text("""
        SELECT r.id_reserva, c.nombre_cancha, r.fecha_reserva, r.hora_inicio
        FROM reserva r
        JOIN cancha c ON r.id_cancha = c.id_cancha
        ORDER BY r.fecha_reserva DESC, r.hora_inicio DESC
        LIMIT 5;
    """)).fetchall()

    for r in reservas_recientes:
        notificaciones.append({
            'titulo': 'Nueva Reserva Confirmada',
            'mensaje': f'Reserva #{r.id_reserva} en {r.nombre_cancha} programada para el {r.fecha_reserva} a las {r.hora_inicio}.',
            'tipo': 'info',
            'icono': 'bi-calendar-check-fill'
        })

    # 3. Próximos Eventos
    eventos_proximos = db.session.execute(text("""
        SELECT nombre_evento, fecha_inicio, fecha_fin
        FROM evento
        ORDER BY fecha_inicio DESC
        LIMIT 3;
    """)).fetchall()

    for e in eventos_proximos:
        notificaciones.append({
            'titulo': 'Evento Programado',
            'mensaje': f'Evento "{e.nombre_evento}" desde {e.fecha_inicio} hasta {e.fecha_fin}.',
            'tipo': 'success',
            'icono': 'bi-trophy-fill'
        })

    return jsonify(notificaciones)