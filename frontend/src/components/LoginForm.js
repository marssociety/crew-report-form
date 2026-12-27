import React, { useState } from 'react';
import { login } from '../utils/api';
import MarsFlag from '../Flag-Mars.svg';

const LoginForm = ({ onLogin, message }) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(password);
      onLogin();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="login-container">
      <img src={MarsFlag} alt="Mars Flag" className="login-flag" />
      <h1>Mars Society Crew Report System</h1>
      <p>{message}</p>
      <form onSubmit={handleSubmit} className="login-form">
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          aria-label="Password"
          className="login-input"
          autoFocus
        />
        <button type="submit" className="login-button" disabled={busy}>Enter</button>
        {error && <p className="login-error" role="alert">{error}</p>}
      </form>
    </div>
  );
};

export default LoginForm;
