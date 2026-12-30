import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import './CrewsView.css';
import { apiFetch } from '../utils/api';
import { missionDates, missionLabel } from '../utils/missions';

const CrewRoster = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [crew, setCrew] = useState(null);
  const [roster, setRoster] = useState([]);
  const [rosterNote, setRosterNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const fetchCrewAndRoster = async () => {
      try {
        setLoading(true);
        const apiUrl = process.env.REACT_APP_API_URL || 'http://localhost:3001';
        const [crewRes, rosterRes] = await Promise.all([
          apiFetch(`${apiUrl}/api/crews/${id}`),
          apiFetch(`${apiUrl}/api/crews/${id}/roster`),
        ]);

        if (!crewRes.ok) throw new Error('Failed to fetch crew');
        const crewData = await crewRes.json();
        setCrew(crewData.data);

        // People are kept in the archive. When the form may not read them, say so
        // instead of showing an empty roster as if nobody had been assigned.
        const rosterData = await rosterRes.json().catch(() => ({}));
        if (rosterRes.ok) {
          setRoster(rosterData.data);
          setRosterNote('');
        } else {
          setRoster([]);
          setRosterNote(rosterData.message || 'The crew roster could not be loaded.');
        }

        setError(null);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchCrewAndRoster();
  }, [id]);

  if (loading) return <div className="crews-view"><div className="crews-loading">Loading crew...</div></div>;
  if (error) return <div className="crews-view"><div className="crews-error">Error: {error}</div></div>;
  if (!crew) return <div className="crews-view"><div className="crews-error">Crew not found</div></div>;

  return (
    <div className="crews-view">
      <div className="crew-detail-header">
        <h1>{missionLabel(crew)}{crew.crew_name ? `: ${crew.crew_name}` : ''}</h1>
        <button onClick={() => navigate('/crews')} className="back-button">
          Back to Crews
        </button>
      </div>

      <div className="crew-info-section">
        <table className="crew-info-table">
          <tbody>
            <tr><td className="field-name">Station</td><td className="field-value">{crew.station}</td></tr>
            <tr><td className="field-name">Crew Number</td><td className="field-value">{crew.crew_number}</td></tr>
            {crew.rotation && <tr><td className="field-name">Rotation</td><td className="field-value">{crew.rotation}</td></tr>}
            {crew.crew_name && <tr><td className="field-name">Crew Name</td><td className="field-value">{crew.crew_name}</td></tr>}
            {crew.season && <tr><td className="field-name">Season</td><td className="field-value">{crew.season}</td></tr>}
            {missionDates(crew) && <tr><td className="field-name">Dates</td><td className="field-value">{missionDates(crew)}</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="roster-section">
        <h2>Crew Roster</h2>
        {rosterNote ? (
          <p className="empty-message">{rosterNote}</p>
        ) : roster.length === 0 ? (
          <p className="empty-message">No crew members assigned yet.</p>
        ) : (
          <table className="roster-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Email</th>
                <th>Affiliation</th>
              </tr>
            </thead>
            <tbody>
              {roster.map((member, idx) => (
                <tr key={idx}>
                  <td>{member.member_name}</td>
                  <td>{member.role_name}</td>
                  <td>{member.member_email || '—'}</td>
                  <td>{member.member_affiliation || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="crew-reports-link">
        <Link to={`/view-reports?crew=${crew.crew_number}`} className="view-reports-btn">
          View Reports for {missionLabel(crew)}
        </Link>
      </div>
    </div>
  );
};

const CrewsList = () => {
  const navigate = useNavigate();
  const [crews, setCrews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const fetchCrews = async () => {
      try {
        setLoading(true);
        const apiUrl = process.env.REACT_APP_API_URL || 'http://localhost:3001';
        const response = await apiFetch(`${apiUrl}/api/crews`);
        if (!response.ok) throw new Error('Failed to fetch crews');
        const data = await response.json();
        setCrews(data.data);
        setError(null);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchCrews();
  }, []);

  if (loading) return <div className="crews-view"><div className="crews-loading">Loading crews...</div></div>;
  if (error) return <div className="crews-view"><div className="crews-error">Error: {error}</div></div>;

  return (
    <div className="crews-view">
      <h1>Crews</h1>

      {crews.length === 0 ? (
        <div className="empty-message">No crews found.</div>
      ) : (
        <div className="crews-table-wrapper">
          <table className="crews-table">
            <thead>
              <tr>
                <th>Station</th>
                <th>Crew Number</th>
                <th>Name</th>
                <th>Dates</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {crews.map((crew) => (
                <tr key={crew.id} className="crew-row" onClick={() => navigate(`/crews/${crew.id}`)}>
                  <td>{crew.station}</td>
                  <td className="crew-number-cell">{crew.crew_number}{crew.rotation ? ` (${crew.rotation})` : ''}</td>
                  <td>{crew.crew_name || ''}</td>
                  <td>{missionDates(crew)}</td>
                  <td>
                    <button className="view-button" onClick={(e) => { e.stopPropagation(); navigate(`/crews/${crew.id}`); }}>
                      View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export { CrewsList, CrewRoster };
export default CrewsList;
