import React, { useState } from 'react';
import { MapPin, Phone, Mail, Clock, Send, CheckCircle2 } from 'lucide-react';
import { api, getApiError } from '../api/client';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import PageTransition from '../components/common/PageTransition';

export default function ContactPage() {
  const { settings } = useSettings();
  const { showToast } = useToast();
  const [form, setForm] = useState({ full_name: '', phone: '', email: '', subject: '', message: '' });
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post('/contact', form);
      setSent(true);
      setForm({ full_name: '', phone: '', email: '', subject: '', message: '' });
      showToast('Message sent! Our skincare specialists will reply soon.');
    } catch (err) {
      showToast(getApiError(err, 'Failed to send message.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageTransition>
      <section className="border-b border-sage-100 bg-alabaster">
        <div className="mx-auto max-w-5xl px-4 py-14 text-center sm:px-6 lg:px-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-sage-600">
            Get in Touch
          </p>
          <h1 className="mt-1 font-display text-5xl font-semibold text-ink">Contact Us</h1>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted">
            Questions about skin type suitability, ingredients, or an existing order? We are here
            to help every day.
          </p>
        </div>
      </section>

      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-12 lg:px-8">
        <div className="space-y-5 lg:col-span-5">
          <div className="card-surface space-y-5 p-6">
            <h2 className="font-display text-2xl font-semibold text-ink">Store Information</h2>

            <div className="flex items-start gap-3 text-sm">
              <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-sage-600" />
              <div>
                <p className="font-semibold text-ink">Boutique Address</p>
                <p className="text-muted">{settings.shop_address}</p>
              </div>
            </div>

            <div className="flex items-start gap-3 text-sm">
              <Phone className="mt-0.5 h-5 w-5 shrink-0 text-sage-600" />
              <div>
                <p className="font-semibold text-ink">Phone</p>
                <p className="text-muted">{settings.shop_phone}</p>
              </div>
            </div>

            <div className="flex items-start gap-3 text-sm">
              <Mail className="mt-0.5 h-5 w-5 shrink-0 text-sage-600" />
              <div>
                <p className="font-semibold text-ink">Email</p>
                <p className="text-muted">{settings.shop_email}</p>
              </div>
            </div>

            <div className="flex items-start gap-3 text-sm">
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-sage-600" />
              <div>
                <p className="font-semibold text-ink">Hours</p>
                <p className="text-muted">{settings.shop_hours}</p>
              </div>
            </div>

            <div className="rounded-2xl bg-sage-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-sage-800">
                Telegram Bot Support
              </p>
              <p className="mt-1 text-xs text-muted">
                Connect with our official bot for live order notifications and tracking.
              </p>
              <a
                href={`https://t.me/${settings.telegram_bot_username || 'JuneSkinCareShopBot'}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary mt-3 py-2 text-xs"
              >
                <Send className="h-3.5 w-3.5" />
                Open @{settings.telegram_bot_username || 'JuneSkinCareShopBot'}
              </a>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="card-surface p-6 sm:p-8">
            <h2 className="font-display text-3xl font-semibold text-ink">Send Us a Message</h2>
            <p className="mt-1 text-xs text-muted">
              Our skincare advisors respond within a few hours during business hours.
            </p>

            {sent ? (
              <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
                <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
                <h3 className="mt-3 font-display text-2xl font-semibold text-ink">
                  Message Received
                </h3>
                <p className="mt-1 text-sm text-muted">
                  Thank you for writing to June Skincare Shop. We will get back to you shortly.
                </p>
                <button
                  type="button"
                  onClick={() => setSent(false)}
                  className="btn-secondary mt-5 text-xs"
                >
                  Send Another Inquiry
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink">Full Name *</label>
                    <input
                      required
                      type="text"
                      value={form.full_name}
                      onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink">Phone Number</label>
                    <input
                      type="tel"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      className="input-field"
                    />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink">Email</label>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink">Subject</label>
                    <input
                      type="text"
                      value={form.subject}
                      onChange={(e) => setForm({ ...form, subject: e.target.value })}
                      placeholder="Skin recommendation, order question..."
                      className="input-field"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-ink">Message *</label>
                  <textarea
                    required
                    rows={4}
                    value={form.message}
                    onChange={(e) => setForm({ ...form, message: e.target.value })}
                    placeholder="How can we help your skincare routine today?"
                    className="input-field"
                  />
                </div>
                <button type="submit" disabled={submitting} className="btn-primary">
                  {submitting ? 'Sending...' : 'Send Message'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
