/*
 * Fake Moonraker + Klipper for previewing the UI without a printer (no hardware, no network).
 *
 *   node scripts/mock-moonraker.mjs          (listens on 127.0.0.1:7125)
 *   npm run serve                            (with .env.development.local pointing to 127.0.0.1)
 *
 * It simulates a printer in the middle of a print: nozzle, bed, MCU, EBB36, Beacon and four
 * stepper drivers (sensors that read in 0.5 °C steps, like the real ones). Only the requests
 * Mainsail needs to show the dashboard are answered; the others get "method not found", as from
 * a Moonraker without that component. Nothing is saved: settings changed in the UI are kept in
 * memory until the mock stops. Listens only on this computer (127.0.0.1).
 * Uses the "ws" package, which is already in node_modules as a dependency of the dev tools.
 */
import http from 'node:http'
import { WebSocketServer } from 'ws'

const HOST = process.env.MOCK_HOST ?? '127.0.0.1'
const PORT = Number(process.env.MOCK_PORT ?? 7125)
const STORE_SIZE = 1200
const START = Date.now() / 1000

// name -> { base, noise, step, target } ; heaters have a target
const SENSORS = {
    extruder: { base: 245, noise: 0.35, step: 0.01, target: 245, heater: true },
    heater_bed: { base: 100, noise: 0.15, step: 0.01, target: 100, heater: true },
    'temperature_sensor mcu': { base: 38, noise: 0.7, step: 0.5 },
    'temperature_sensor EBB36': { base: 46, noise: 0.7, step: 0.5 },
    'temperature_sensor beacon_coil': { base: 52, noise: 0.2, step: 0.01 },
    'temperature_sensor stepper_x': { base: 58, noise: 0.7, step: 0.5 },
    'temperature_sensor stepper_x1': { base: 57, noise: 0.7, step: 0.5 },
    'temperature_sensor stepper_y': { base: 56, noise: 0.7, step: 0.5 },
    'temperature_sensor stepper_y1': { base: 55, noise: 0.7, step: 0.5 },
}

/** deterministic pseudo random noise in [-1, 1] for a sensor at a time (seconds) */
const noise = (name, t) => {
    let h = 0
    for (const c of name) h = (h * 31 + c.charCodeAt(0)) | 0
    const x = Math.sin(t * 12.9898 + h * 78.233) * 43758.5453

    return (x - Math.floor(x)) * 2 - 1
}

const reading = (name, t) => {
    const s = SENSORS[name]
    const slow = s.heater ? 0 : 1.5 * Math.sin(t / 90 + name.length)
    const value = s.base + slow + s.noise * noise(name, Math.floor(t))

    return Math.round(value / s.step) * s.step
}

const power = (name, t) => (SENSORS[name].heater ? 0.45 + 0.1 * noise(name + 'p', Math.floor(t)) : undefined)

const temperatureObject = (name, t) => {
    const s = SENSORS[name]
    const obj = { temperature: Number(reading(name, t).toFixed(2)) }
    if (s.heater) Object.assign(obj, { target: s.target, power: Number(power(name, t).toFixed(3)) })

    return obj
}

const PRINT_TIME = 3 * 3600

const objects = () => {
    const now = Date.now() / 1000
    const elapsed = 4200 + (now - START)
    const progress = Math.min(elapsed / PRINT_TIME, 1)
    const temps = Object.fromEntries(Object.keys(SENSORS).map((name) => [name, temperatureObject(name, now)]))

    return {
        webhooks: { state: 'ready', state_message: 'Printer is ready' },
        configfile: {
            settings: {
                extruder: { max_temp: 300, min_temp: 0, min_extrude_temp: 170 },
                heater_bed: { max_temp: 120, min_temp: 0 },
                printer: { kinematics: 'corexy', max_velocity: 500, max_accel: 10000 },
                stepper_x: { position_min: 0, position_max: 350 },
                stepper_y: { position_min: 0, position_max: 350 },
                stepper_z: { position_min: -5, position_max: 340 },
                'temperature_sensor mcu': { sensor_type: 'temperature_mcu' },
                'temperature_sensor ebb36': { sensor_type: 'temperature_mcu' },
                'temperature_sensor beacon_coil': { sensor_type: 'beacon_coil' },
                'temperature_sensor stepper_x': { sensor_type: 'tmc5160' },
                'temperature_sensor stepper_x1': { sensor_type: 'tmc5160' },
                'temperature_sensor stepper_y': { sensor_type: 'tmc5160' },
                'temperature_sensor stepper_y1': { sensor_type: 'tmc5160' },
            },
            config: {},
            save_config_pending: false,
            warnings: [],
        },
        heaters: {
            available_heaters: ['extruder', 'heater_bed'],
            available_sensors: Object.keys(SENSORS),
            available_monitors: [],
        },
        ...temps,
        fan: { speed: 0.8, rpm: null },
        toolhead: {
            homed_axes: 'xyz',
            position: [175, 175, 12.4, 0],
            max_velocity: 500,
            max_accel: 10000,
            extruder: 'extruder',
            axis_minimum: [0, 0, -5, 0],
            axis_maximum: [350, 350, 340, 0],
        },
        gcode_move: {
            speed_factor: 1,
            extrude_factor: 1,
            homing_origin: [0, 0, 0, 0],
            position: [175, 175, 12.4, 0],
            gcode_position: [175, 175, 12.4, 0],
            absolute_coordinates: true,
            speed: 6000,
        },
        motion_report: { live_position: [175, 175, 12.4, 0], live_velocity: 180, live_extruder_velocity: 6 },
        print_stats: {
            filename: 'benchy_monolith.gcode',
            state: 'printing',
            total_duration: elapsed,
            print_duration: elapsed - 60,
            filament_used: 12500 * progress,
            message: '',
            info: { total_layer: 210, current_layer: Math.round(210 * progress) },
        },
        virtual_sdcard: { is_active: true, progress, file_path: '/home/pi/printer_data/gcodes/benchy_monolith.gcode' },
        display_status: { progress, message: null },
        idle_timeout: { state: 'Printing', printing_time: elapsed },
        pause_resume: { is_paused: false },
        system_stats: { sysload: 0.8, cputime: 100, memavail: 3000000 },
        mcu: { mcu_version: 'v0.12.0', last_stats: { mcu_awake: 0.01, mcu_task_avg: 0.00001, freq: 180000000 } },
        exclude_object: { objects: [], excluded_objects: [], current_object: null },
    }
}

const temperatureStore = () => {
    const now = Math.floor(Date.now() / 1000)
    const store = {}
    for (const name of Object.keys(SENSORS)) {
        const entry = { temperatures: [] }
        if (SENSORS[name].heater) Object.assign(entry, { targets: [], powers: [] })
        for (let i = STORE_SIZE - 1; i >= 0; i--) {
            const t = now - i
            entry.temperatures.push(Number(reading(name, t).toFixed(2)))
            if (entry.targets) {
                entry.targets.push(SENSORS[name].target)
                entry.powers.push(Number(power(name, t).toFixed(3)))
            }
        }
        store[name] = entry
    }

    return store
}

const pick = (requested) => {
    const all = objects()
    const out = {}
    for (const [name, fields] of Object.entries(requested ?? {})) {
        if (!(name in all)) continue
        if (!fields) out[name] = all[name]
        else out[name] = Object.fromEntries(fields.filter((f) => f in all[name]).map((f) => [f, all[name][f]]))
    }

    return out
}

let database = {
    mainsail: {
        // as Mainsail saves it when the theme is chosen in the settings (logo and primary color too)
        uiSettings: { theme: 'monolith-v3', mode: 'dark', logo: '#FFCC00', primary: '#FFCC00' },
        general: { printername: 'Monolith (anteprima)' },
    },
}

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

/** 'a.b.c' -> ['a', 'b', 'c']; keys that would reach the object prototype are refused */
const keyParts = (key) => {
    const parts = String(key ?? '').split('.')
    if (parts.some((part) => ['__proto__', 'prototype', 'constructor', ''].includes(part)))
        throw { code: 400, message: `Invalid key '${key}'` }

    return parts
}

const FILE = {
    path: 'benchy_monolith.gcode',
    filename: 'benchy_monolith.gcode',
    modified: START - 3600,
    size: 4500000,
    permissions: 'rw',
}

const methods = {
    'server.connection.identify': () => ({ connection_id: 1 }),
    'server.websocket.id': () => ({ websocket_id: 1 }),
    'server.info': () => ({
        klippy_connected: true,
        klippy_state: 'ready',
        components: ['database', 'file_manager', 'klippy_apis', 'machine', 'data_store', 'proc_stats'],
        failed_components: [],
        registered_directories: ['gcodes', 'config'],
        warnings: [],
        websocket_count: 1,
        moonraker_version: 'v0.9.3-0-mock',
        missing_klippy_requirements: [],
        api_version: [1, 5, 0],
        api_version_string: '1.5.0',
    }),
    'server.config': () => ({
        config: { server: {}, file_manager: {}, data_store: { temperature_store_size: STORE_SIZE } },
    }),
    'machine.system_info': () => ({
        system_info: {
            cpu_info: {
                cpu_count: 4,
                processor: 'aarch64',
                model: 'Raspberry Pi 5 (anteprima)',
                total_memory: 8000000,
            },
            distribution: { name: 'Debian GNU/Linux 12', id: 'debian', version: '12' },
            available_services: ['klipper', 'moonraker', 'KlipperScreen'],
            service_state: {},
            network: {},
        },
    }),
    'machine.proc_stats': () => ({
        moonraker_stats: [],
        throttled_state: { bits: 0, flags: [] },
        cpu_temp: 52.3,
        network: {},
        system_cpu_usage: { cpu: 12 },
        system_memory: { total: 8000000, available: 6000000, used: 2000000 },
        system_uptime: 9000,
        websocket_connections: 1,
    }),
    'server.database.list': () => ({ namespaces: Object.keys(database) }),
    'server.database.get_item': (p) => {
        if (!Object.hasOwn(database, p.namespace))
            throw { code: -32601, message: `Namespace '${p.namespace}' not found` }
        let value = database[p.namespace]
        if (p.key)
            for (const part of keyParts(p.key))
                value = isRecord(value) && Object.hasOwn(value, part) ? value[part] : undefined
        if (value === undefined) throw { code: 404, message: `Key '${p.key}' not found` }

        return { namespace: p.namespace, key: p.key ?? null, value }
    },
    'server.database.post_item': (p) => {
        const parts = keyParts(`${p.namespace}.${p.key}`)
        let node = database
        for (const part of parts.slice(0, -1)) {
            if (!isRecord(node[part])) node[part] = {}
            node = node[part]
        }
        node[parts[parts.length - 1]] = p.value

        return { namespace: p.namespace, key: p.key, value: p.value }
    },
    'server.database.delete_item': (p) => {
        const parts = keyParts(`${p.namespace}.${p.key}`)
        let node = database
        for (const part of parts.slice(0, -1)) node = isRecord(node?.[part]) ? node[part] : undefined
        if (!node || !Object.hasOwn(node, parts[parts.length - 1]))
            throw { code: 404, message: `Key '${p.key}' not found` }
        const value = node[parts[parts.length - 1]]
        delete node[parts[parts.length - 1]]

        return { namespace: p.namespace, key: p.key, value }
    },
    'server.gcode_store': () => ({ gcode_store: [] }),
    'server.temperature_store': () => temperatureStore(),
    'server.files.roots': () => [
        { name: 'gcodes', path: '/home/pi/printer_data/gcodes', permissions: 'rw' },
        { name: 'config', path: '/home/pi/printer_data/config', permissions: 'rw' },
    ],
    'server.files.list': () => [FILE],
    'server.files.get_directory': (p) => ({
        dirs: [],
        files: String(p?.path ?? '').startsWith('gcodes') ? [FILE] : [],
        disk_usage: { total: 30000000000, used: 9000000000, free: 21000000000 },
        root_info: { name: String(p?.path ?? 'gcodes').split('/')[0], permissions: 'rw' },
    }),
    'server.files.metadata': () => ({
        ...FILE,
        estimated_time: PRINT_TIME,
        layer_height: 0.2,
        first_layer_height: 0.2,
        object_height: 42,
        filament_total: 15000,
        slicer: 'OrcaSlicer',
        thumbnails: [],
    }),
    'server.webcams.list': () => ({ webcams: [] }),
    'printer.info': () => ({
        state: 'ready',
        state_message: 'Printer is ready',
        hostname: 'monolith-anteprima',
        software_version: 'v0.12.0-0-mock',
        cpu_info: 'Raspberry Pi 5',
        klipper_path: '/home/pi/klipper',
        python_path: '/home/pi/klippy-env/bin/python',
        log_file: '/home/pi/printer_data/logs/klippy.log',
        config_file: '/home/pi/printer_data/config/printer.cfg',
    }),
    'printer.objects.list': () => ({ objects: Object.keys(objects()) }),
    'printer.objects.query': (p) => ({ eventtime: Date.now() / 1000, status: pick(p?.objects) }),
    'printer.objects.subscribe': (p, client) => {
        client.subscribed = { ...(client.subscribed ?? {}), ...(p?.objects ?? {}) }
        const status = pick(p?.objects)
        client.sent = { ...(client.sent ?? {}), ...JSON.parse(JSON.stringify(status)) }

        return { eventtime: Date.now() / 1000, status }
    },
    'printer.gcode.help': () => ({}),
    'printer.gcode.script': () => 'ok',
    'machine.update.status': () => ({ busy: false, github_rate_limit: 60, version_info: {} }),
}

/** { object: { field: value } } of the fields whose value differs from what was sent before */
const changedFields = (sent, current) => {
    const out = {}
    for (const [name, fields] of Object.entries(current)) {
        for (const [field, value] of Object.entries(fields)) {
            const json = JSON.stringify(value)
            if (JSON.stringify(sent[name]?.[field]) === json) continue
            out[name] ??= {}
            out[name][field] = JSON.parse(json)
        }
    }

    return out
}

const server = http.createServer((req, res) => {
    res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' })
    res.end(JSON.stringify({ error: { code: 404, message: 'not available in the mock' } }))
})

const wss = new WebSocketServer({ server, path: '/websocket' })
wss.on('connection', (socket) => {
    const client = { subscribed: {} }
    socket.on('message', (raw) => {
        let msg
        try {
            msg = JSON.parse(raw.toString())
        } catch {
            return
        }
        const handler = Object.hasOwn(methods, msg.method) ? methods[msg.method] : null
        try {
            // like Moonraker: unknown methods (and components the mock doesn't have) are an error
            if (!handler) throw { code: -32601, message: `Method not found: ${msg.method}` }
            const result = handler(msg.params ?? {}, client)
            socket.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }))
        } catch (error) {
            socket.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error }))
        }
    })
    // like Moonraker: only the fields that changed since the last update
    const timer = setInterval(() => {
        if (!Object.keys(client.subscribed).length) return
        const status = changedFields(client.sent ?? {}, pick(client.subscribed))
        if (!Object.keys(status).length) return
        for (const [name, fields] of Object.entries(status)) client.sent[name] = { ...client.sent[name], ...fields }
        socket.send(
            JSON.stringify({
                jsonrpc: '2.0',
                method: 'notify_status_update',
                params: [status, Date.now() / 1000],
            })
        )
    }, 1000)
    socket.on('close', () => clearInterval(timer))
})

server.listen(PORT, HOST, () => console.log(`mock moonraker on ws://${HOST}:${PORT}/websocket`))
