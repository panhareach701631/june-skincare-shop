import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Leaf, Lock, ArrowLeft } from 'lucide-react';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { getApiError } from '../../api/client';

export default function AdminLoginPage() {
  const { admin, login } = useAdminAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('admin@juneskincare.shop');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (admin) {
    return <Navigate to="/admin" replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Please enter your administrator email and password.');
      return;
    }
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(getApiError(err, 'Invalid administrator credentials.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F7FAF8] px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-[#E4ECE6] bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#DCE8DC] text-[#213D29]">
            <Leaf className="h-6 w-6" />
          </span>
          <h1 className="mt-3 font-display text-2xl font-bold text-[#1F2922] sm:text-3xl">
            June Skincare Admin
          </h1>
          <p className="mt-1 text-xs text-[#647268] sm:text-sm">
            Sign in to manage orders, products, customers, and Telegram alerts.
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#1F2922]">
              Admin Email
            </label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="admin-input"
              placeholder="admin@juneskincare.shop"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#1F2922]">
              Password
            </label>
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="admin-input"
              placeholder="Enter password"
            />
          </div>
          <button type="submit" disabled={submitting} className="admin-btn-primary w-full">
            <Lock className="h-4 w-4" />
            {submitting ? 'Signing In...' : 'Sign In'}
          </button>
        </form>

        <div className="mt-6 text-center">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#647268] hover:text-[#1F2922]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Storefront
          </Link>
        </div>
      </div>
    </div>
  );
}
