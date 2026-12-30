import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import './ViewCrewReports.css';
import { apiFetch } from '../utils/api';
import { STATIONS } from '../utils/stations';

const PAGE_SIZE = 50;

const START_FILTERS = {
  startDate: '',
  endDate: '',
  station: 'ALL',
  crewNumber: '',
  reportType: 'ALL',
  author: '',
  searchText: ''
};

const buildQuery = (filters, page) => {
  const params = new URLSearchParams({ limit: PAGE_SIZE, offset: page * PAGE_SIZE });
  const set = (name, value) => { if (value && value !== 'ALL') params.set(name, value); };
  set('from', filters.startDate);
  set('to', filters.endDate);
  set('station', filters.station);
  set('crew', filters.crewNumber);
  set('type', filters.reportType);
  set('author', filters.author);
  set('q', filters.searchText);
  return params.toString();
};

const ViewCrewReports = () => {
  const navigate = useNavigate();
  const [reports, setReports] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filters, setFilters] = useState(START_FILTERS);

  useEffect(() => {
    let current = true; // ignore answers to a search that has since changed
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const apiUrl = process.env.REACT_APP_API_URL || 'http://localhost:3001';
        const response = await apiFetch(`${apiUrl}/api/reports?${buildQuery(filters, page)}`);
        if (!response.ok) throw new Error('Failed to fetch reports');
        const result = await response.json();
        if (!current) return;
        setReports(result.data);
        setTotal(result.total);
        setError(null);
      } catch (err) {
        if (current) setError(err.message);
      } finally {
        if (current) setLoading(false);
      }
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [filters, page]);

  const handleFilterChange = (field, value) => {
    setPage(0);
    setFilters(prev => ({ ...prev, [field]: value }));
  };

  const resetFilters = () => {
    setPage(0);
    setFilters(START_FILTERS);
  };

  const searching = Object.keys(START_FILTERS).some((k) => filters[k] !== START_FILTERS[k]);
  const first = page * PAGE_SIZE + 1;
  const last = Math.min(total, (page + 1) * PAGE_SIZE);

  const pager = total > PAGE_SIZE && (
    <div className="filter-actions">
      <button className="reset-btn" disabled={page === 0 || loading} onClick={() => setPage(page - 1)}>Previous</button>
      <span className="results-count">Page {page + 1} of {Math.ceil(total / PAGE_SIZE)}</span>
      <button className="reset-btn" disabled={last >= total || loading} onClick={() => setPage(page + 1)}>Next</button>
    </div>
  );

  return (
    <div className="view-crew-reports">
      <h1>Reports filed with this form</h1>
      <p className="view-reports-intro">
        Every report filed here is listed below. Reports from past missions are in the{' '}
        <a href="/archive/">Crew Report Archive</a>.
      </p>

      {/* Search and Filter Section */}
      <div className="filters-section">
        <h2>Search & Filter</h2>

        <div className="filters-grid">
          <div className="filter-group">
            <label>Start Date</label>
            <input
              type="date"
              value={filters.startDate}
              onChange={(e) => handleFilterChange('startDate', e.target.value)}
            />
          </div>

          <div className="filter-group">
            <label>End Date</label>
            <input
              type="date"
              value={filters.endDate}
              onChange={(e) => handleFilterChange('endDate', e.target.value)}
            />
          </div>

          <div className="filter-group">
            <label>Station</label>
            <select
              value={filters.station}
              onChange={(e) => handleFilterChange('station', e.target.value)}
            >
              <option value="ALL">All Stations</option>
              {STATIONS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>

          <div className="filter-group">
            <label>Report Type</label>
            <select
              value={filters.reportType}
              onChange={(e) => handleFilterChange('reportType', e.target.value)}
            >
              <option value="ALL">All Types</option>
              <option value="sol_summary">Sol Summary</option>
              <option value="operations_report">Operations</option>
              <option value="greenhab_report">GreenHab</option>
              <option value="eva_report">EVA Report</option>
              <option value="eva_request">EVA Request</option>
              <option value="journalist_report">Journalist</option>
              <option value="photos_of_the_day">Photos of the Day</option>
              <option value="astronomy_report">Astronomy</option>
              <option value="hso_checklist">HSO Checklist</option>
              <option value="checkout_checklist">Checkout</option>
              <option value="food_inventory">Food Inventory</option>
            </select>
          </div>

          <div className="filter-group">
            <label>Crew Number</label>
            <input
              type="text"
              value={filters.crewNumber}
              onChange={(e) => handleFilterChange('crewNumber', e.target.value)}
              placeholder="Search crew number..."
            />
          </div>

          <div className="filter-group">
            <label>Author</label>
            <input
              type="text"
              value={filters.author}
              onChange={(e) => handleFilterChange('author', e.target.value)}
              placeholder="Search author..."
            />
          </div>

          <div className="filter-group full-width">
            <label>Search Text (Title, Content, Mission Name)</label>
            <input
              type="text"
              value={filters.searchText}
              onChange={(e) => handleFilterChange('searchText', e.target.value)}
              placeholder="Search in title, content, or mission name..."
            />
          </div>
        </div>

        <div className="filter-actions">
          <button onClick={resetFilters} className="reset-btn">
            Reset Filters
          </button>
          <span className="results-count">
            {loading ? 'Loading...' : total === 0 ? '0 reports' : `Showing ${first} to ${last} of ${total.toLocaleString()} reports`}
          </span>
        </div>
      </div>

      {error && <div className="view-reports-error">Error: {error}</div>}
      {pager}

      {/* Reports List */}
      <div className="reports-list" aria-busy={loading}>
        {reports.length === 0 ? (!loading && !error &&
          <div className="no-results">
            {searching
              ? 'No report filed with this form matches your search.'
              : 'No report has been filed with this form yet.'}{' '}
            For past missions, search the <a href="/archive/">Crew Report Archive</a>.
          </div>
        ) : (
          reports.map((report) => (
            <div key={report.report_id} className="report-card">
              <div className="report-card-header">
                <h3>{report.title}</h3>
                <button
                  className="view-button"
                  onClick={() => navigate(`/view-reports/${report.report_id}`)}
                >
                  View Details
                </button>
              </div>
              <table className="report-summary-table">
                <tbody>
                  <tr>
                    <td className="field-name">report_id</td>
                    <td className="field-value">{report.report_id}</td>
                  </tr>
                  <tr>
                    <td className="field-name">author</td>
                    <td className="field-value">{report.author}</td>
                  </tr>
                  <tr>
                    <td className="field-name">report_date</td>
                    <td className="field-value">{report.report_date}</td>
                  </tr>
                  <tr>
                    <td className="field-name">station</td>
                    <td className="field-value">{report.station}</td>
                  </tr>
                  <tr>
                    <td className="field-name">crew_number</td>
                    <td className="field-value">{report.crew_number}</td>
                  </tr>
                  <tr>
                    <td className="field-name">mission_name</td>
                    <td className="field-value">{report.mission_name}</td>
                  </tr>
                  <tr>
                    <td className="field-name">report_type</td>
                    <td className="field-value">{report.report_type}</td>
                  </tr>
                  <tr>
                    <td className="field-name">mission_type</td>
                    <td className="field-value">{report.mission_type}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          ))
        )}
      </div>
      {pager}
    </div>
  );
};

export default ViewCrewReports;
