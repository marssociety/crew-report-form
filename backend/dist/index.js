"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const morgan_1 = __importDefault(require("morgan"));
const report_schema_json_1 = __importDefault(require("./report_schema.json"));
const auth_1 = require("./auth");
const validation_1 = require("./validation");
const database_1 = __importDefault(require("./database/database"));
const reportRepository_1 = require("./database/reportRepository");
const startupCheck_1 = require("./database/startupCheck");
const responses_1 = require("./routes/responses");
const greenhab_1 = __importDefault(require("./routes/greenhab"));
const solSummary_1 = __importDefault(require("./routes/solSummary"));
const operations_1 = __importDefault(require("./routes/operations"));
const evaReport_1 = __importDefault(require("./routes/evaReport"));
const evaRequest_1 = __importDefault(require("./routes/evaRequest"));
const journalist_1 = __importDefault(require("./routes/journalist"));
const photos_1 = __importDefault(require("./routes/photos"));
const astronomy_1 = __importDefault(require("./routes/astronomy"));
const hsoChecklist_1 = __importDefault(require("./routes/hsoChecklist"));
const checkout_1 = __importDefault(require("./routes/checkout"));
const foodInventory_1 = __importDefault(require("./routes/foodInventory"));
const crews_1 = __importDefault(require("./routes/crews"));
const crewMembers_1 = __importDefault(require("./routes/crewMembers"));
const roles_1 = __importDefault(require("./routes/roles"));
const crewAssignments_1 = __importDefault(require("./routes/crewAssignments"));
const equipment_1 = __importDefault(require("./routes/equipment"));
const app = (0, express_1.default)();
const port = process.env.PORT || 3001;
const db = database_1.default.getInstance();
const reportRepo = new reportRepository_1.ReportRepository();
// Stops the server here if no password is set, rather than running without a login
const auth = (0, auth_1.createAuth)({
    stationPassword: process.env.STATION_PASSWORD,
    adminPassword: process.env.ADMIN_PASSWORD,
});
app.set('trust proxy', 'loopback'); // Nginx on this machine; gives the login limiter the real address
app.use((0, helmet_1.default)());
app.use((0, cors_1.default)());
app.use((0, morgan_1.default)('combined'));
// Everything under /api needs a login, except logging in
app.post('/api/login', auth.login);
app.use('/api', auth.requireLogin);
app.use(express_1.default.json({ limit: '10mb' }));
// Mount routes
app.use('/api/reports/greenhab', greenhab_1.default);
app.use('/api/reports/sol-summary', solSummary_1.default);
app.use('/api/reports/operations', operations_1.default);
app.use('/api/reports/eva', evaReport_1.default);
app.use('/api/reports/eva-request', evaRequest_1.default);
app.use('/api/reports/journalist', journalist_1.default);
app.use('/api/reports/photos', photos_1.default);
app.use('/api/reports/astronomy', astronomy_1.default);
app.use('/api/reports/hso-checklist', hsoChecklist_1.default);
app.use('/api/reports/checkout', checkout_1.default);
app.use('/api/reports/food-inventory', foodInventory_1.default);
// Reference data routes
app.use('/api/crews', crews_1.default);
app.use('/api/crew-members', crewMembers_1.default);
app.use('/api/roles', roles_1.default);
app.use('/api/crew-assignments', crewAssignments_1.default);
app.use('/api/equipment', equipment_1.default);
app.get('/api/schema', (_req, res) => {
    res.json(report_schema_json_1.default);
});
app.get('/api/schema/types', (_req, res) => {
    res.json({ report_types: validation_1.REPORT_TYPES, accepted_aliases: validation_1.ALL_ACCEPTED_TYPES });
});
app.post('/api/validate', (req, res) => {
    const result = (0, validation_1.validateSubmission)(req.body);
    if (result.valid) {
        res.json({ valid: true, data: req.body });
    }
    else {
        res.status(400).json({ valid: false, errors: result.errors });
    }
});
// Full-text search across reports (must be before /api/reports/:id)
app.get('/api/reports/search', async (req, res) => {
    try {
        const q = req.query.q;
        if (!q || q.trim().length === 0) {
            return res.status(400).json({ error: 'Query parameter "q" is required' });
        }
        const reports = await reportRepo.search(q);
        const mapped = reports.map(r => ({
            report_id: r.id,
            title: r.title || `${r.report_type} report`,
            author: r.author || '',
            station: r.station || 'MDRS',
            crew_number: r.crew_number,
            report_date: r.report_date,
            report_type: r.report_type,
            sol: r.sol,
        }));
        res.json({ success: true, data: mapped, count: mapped.length });
    }
    catch (error) {
        console.error('Error searching reports:', error);
        res.status(500).json({ error: 'Search failed' });
    }
});
// One page of reports (used by ViewCrewReports.js)
// Query: limit (up to 200), offset, station, type, from, to, crew, author, q
app.get('/api/reports', async (req, res) => {
    try {
        const text = (name) => {
            const v = req.query[name];
            return typeof v === 'string' && v.trim() ? v.trim() : undefined;
        };
        const whole = (name, fallback) => {
            const v = text(name);
            return v && /^\d{1,9}$/.test(v) ? Number(v) : fallback;
        };
        const day = (v) => v === undefined || (/^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) &&
            new Date(v).toISOString().startsWith(v));
        const [from, to] = [text('from'), text('to')];
        if (!day(from) || !day(to)) {
            return res.status(400).json({ error: 'from and to must be dates like 2026-01-31' });
        }
        const { rows, total } = await reportRepo.list({ station: text('station'), type: text('type'), from, to, crew: text('crew'), author: text('author'), q: text('q') }, Math.min(Math.max(whole('limit', 50), 1), 200), whole('offset', 0));
        res.json({
            success: true,
            total,
            data: rows.map(r => ({
                report_id: r.id,
                title: r.title || `${r.report_type} report`,
                author: r.author || '',
                station: r.station || 'MDRS',
                mission_name: r.mission_name || '',
                crew_number: r.crew_number,
                mission_type: r.mission_type || '',
                report_date: r.report_date,
                report_type: r.report_type,
                sol: r.sol,
            })),
        });
    }
    catch (error) {
        console.error('Error retrieving reports:', error);
        res.status(500).json({ error: 'Failed to retrieve reports' });
    }
});
// Get specific report by ID (used by CrewReportView.js)
app.get('/api/reports/:id', async (req, res) => {
    try {
        const report = (0, responses_1.isReportId)(req.params.id) ? await reportRepo.findById(req.params.id) : null;
        if (!report) {
            return res.status(404).json({ error: 'Report not found' });
        }
        // Map to frontend-expected shape
        res.json({
            report_id: report.id,
            title: report.title || `${report.report_type} report`,
            author: report.author || '',
            station: report.station || 'MDRS',
            mission_name: report.mission_name || '',
            crew_number: report.crew_number,
            mission_type: report.mission_type || '',
            mission_start_date: report.mission_start_date || '',
            mission_duration_day: report.mission_duration_day,
            report_date: report.report_date,
            report_type: report.report_type,
            sol: report.sol,
            content: report.content || report.email_body || '',
            report_data: report.report_data,
            email_subject: report.email_subject,
            email_body: report.email_body,
            created_at: report.created_at,
        });
    }
    catch (error) {
        // The database's own message stays in the log. It can name tables and columns.
        console.error('Error retrieving report:', error);
        res.status(500).json({ error: 'Failed to retrieve report' });
    }
});
// Archive statistics
app.get('/api/stats', async (_req, res) => {
    try {
        const result = await db.query('SELECT * FROM archive_stats');
        res.json({ success: true, data: result.rows[0] || {} });
    }
    catch (error) {
        (0, responses_1.sendDbError)(res, error, 'Archive statistics');
    }
});
app.get('/health', (_req, res) => {
    res.json({ status: 'healthy', timestamp: new Date().toISOString() });
});
// Check the database, then start. The server changes nothing in the database's structure:
// an administrator applies the schema with "npm run migrate".
const startServer = async () => {
    try {
        let check;
        try {
            check = await (0, startupCheck_1.checkDatabase)((sql, params) => db.query(sql, params));
        }
        catch (error) {
            // pg error messages do not include the connection string or password
            console.error(`The database could not be reached or checked, so the server has not started: ${error instanceof Error ? error.message : error}`);
            console.error('Check DATABASE_URL.');
            process.exit(1);
        }
        if (check.problems.length) {
            console.error((0, startupCheck_1.describeProblems)(check.problems));
            process.exit(1);
        }
        check.warnings.forEach(warning => console.warn(`Warning: ${warning}`));
        const server = app.listen(port, () => {
            console.log(`Server running on port ${port}`);
            console.log('Database connected and ready');
        });
        // Graceful shutdown
        const shutdown = async () => {
            console.log('Shutting down gracefully...');
            server.close();
            await db.close();
            process.exit(0);
        };
        process.on('SIGTERM', shutdown);
        process.on('SIGINT', shutdown);
    }
    catch (error) {
        console.error('Failed to start the server:', error);
        process.exit(1);
    }
};
startServer();
