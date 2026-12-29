'use client';

import { useState, useEffect } from 'react';
import { createClient, type Session } from '@supabase/supabase-js';

// Single shared Supabase client so auth session persists cleanly
const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
const supabaseKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'placeholder';

const supabase = createClient(supabaseUrl, supabaseKey);

interface FleetUnit {
  id: string;
  client_name: string;
  machine_model: string;
  serial_number: string;
  leasing_plan: string;
  location: string;
  toner_percentage?: number | null;
  toner_c: number | null;
  toner_m: number | null;
  toner_y: number | null;
  toner_k: number | null;
  waste_toner?: number | null;
  drum_life?: number | null;
  drum_c: number | null;
  drum_m: number | null;
  drum_y: number | null;
  drum_k: number | null;
  error_code: string | null;
  counter_total: number;
  counter_black?: number | null;
  counter_color?: number | null;
  contract_start: string | null;
  contract_end: string | null;
  updated_by?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
}

type FilterType = 'all' | 'low_toner' | 'errors' | 'expiring';

const EMPTY_FORM = {
  client_name: '',
  machine_model: '',
  serial_number: '',
  leasing_plan: 'Full Lease',
  location: '',
  toner_c: 100,
  toner_m: 100,
  toner_y: 100,
  toner_k: 100,
  waste_toner: 100,
  drum_c: 100,
  drum_m: 100,
  drum_y: 100,
  drum_k: 100,
  error_code: '',
  counter_total: 0,
  contract_start: '',
  contract_end: '',
};

export default function FleetPage() {
  // Auth state
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  // Fleet state
  const [units, setUnits] = useState<FleetUnit[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterType>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form State
  const [formData, setFormData] = useState(EMPTY_FORM);

  // Check current login session on page load
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setAuthLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Auto-logout after 30 minutes of inactivity
  useEffect(() => {
    if (!session) return;

    const IDLE_LIMIT_MS = 30 * 60 * 1000; // 30 minutes
    let idleTimer: ReturnType<typeof setTimeout>;

    const resetTimer = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(async () => {
        await supabase.auth.signOut();
        setUnits([]);
        alert('You were logged out due to 30 minutes of inactivity.');
      }, IDLE_LIMIT_MS);
    };

    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer));
    resetTimer();

    return () => {
      clearTimeout(idleTimer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [session]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setSigningIn(true);

    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      setAuthError(error.message);
    }
    setSigningIn(false);
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    setUnits([]);
  }

  async function fetchUnits() {
    const { data, error } = await supabase
      .from('fleet_units')
      .select('*')
      .order('created_at', { ascending: false });
    if (!error && data) {
      setUnits(data as FleetUnit[]);
    }
  }

  // Only load data & subscribe when logged in
  useEffect(() => {
    if (!session) return;

    fetchUnits();

    const channel = supabase
      .channel('realtime_fleet_units')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'fleet_units' },
        () => {
          fetchUnits();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [session]);

  function openAddModal() {
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setIsModalOpen(true);
  }

  function openEditModal(unit: FleetUnit) {
    setEditingId(unit.id);
    setFormData({
      client_name: unit.client_name || '',
      machine_model: unit.machine_model || '',
      serial_number: unit.serial_number || '',
      leasing_plan: unit.leasing_plan || 'Full Lease',
      location: unit.location || '',
      toner_c: unit.toner_c ?? unit.toner_percentage ?? 100,
      toner_m: unit.toner_m ?? unit.toner_percentage ?? 100,
      toner_y: unit.toner_y ?? unit.toner_percentage ?? 100,
      toner_k: unit.toner_k ?? unit.toner_percentage ?? 100,
      waste_toner: unit.waste_toner ?? 100,
      drum_c: unit.drum_c ?? unit.drum_life ?? 100,
      drum_m: unit.drum_m ?? unit.drum_life ?? 100,
      drum_y: unit.drum_y ?? unit.drum_life ?? 100,
      drum_k: unit.drum_k ?? unit.drum_life ?? 100,
      error_code: unit.error_code || '',
      counter_total: unit.counter_total ?? 0,
      contract_start: unit.contract_start || '',
      contract_end: unit.contract_end || '',
    });
    setIsModalOpen(true);
  }

  async function handleSaveUnit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);

    try {
      const payload = {
        client_name: formData.client_name,
        machine_model: formData.machine_model,
        serial_number: formData.serial_number,
        leasing_plan: formData.leasing_plan,
        location: formData.location,
        toner_c: Number(formData.toner_c),
        toner_m: Number(formData.toner_m),
        toner_y: Number(formData.toner_y),
        toner_k: Number(formData.toner_k),
        waste_toner: Number(formData.waste_toner),
        drum_c: Number(formData.drum_c),
        drum_m: Number(formData.drum_m),
        drum_y: Number(formData.drum_y),
        drum_k: Number(formData.drum_k),
        error_code: formData.error_code.trim() || null,
        counter_total: Number(formData.counter_total),
        contract_start: formData.contract_start || null,
        contract_end: formData.contract_end || null,
        updated_by: session?.user?.email || null,
      };

      const { error } = editingId
        ? await supabase.from('fleet_units').update(payload).eq('id', editingId)
        : await supabase.from('fleet_units').insert([payload]);

      if (error) {
        alert(`Error ${editingId ? 'updating' : 'adding'} unit: ` + error.message);
      } else {
        setIsModalOpen(false);
        setEditingId(null);
        setFormData(EMPTY_FORM);
        fetchUnits();
      }
    } catch (err: any) {
      alert('An error occurred: ' + (err.message || err));
    } finally {
      setLoading(false);
    }
  }

  async function handleDeleteUnit(unit: FleetUnit) {
    if (!confirm(`Are you sure you want to delete ${unit.client_name} (${unit.serial_number})?`)) return;

    // 1. Log who deleted the unit
    await supabase.from('deleted_logs').insert([
      {
        client_name: unit.client_name,
        machine_model: unit.machine_model,
        serial_number: unit.serial_number,
        deleted_by: session?.user?.email || 'unknown',
      },
    ]);

    // 2. Delete the unit from fleet_units
    const { error } = await supabase.from('fleet_units').delete().eq('id', unit.id);

    if (error) {
      alert('Error deleting unit: ' + error.message);
    } else {
      fetchUnits();
    }
  }

  function getContractStatus(contractEnd: string | null) {
    if (!contractEnd) return { label: 'No Expiry Set', color: 'bg-gray-100 text-gray-500', isExpiring: false };

    const today = new Date();
    const endDate = new Date(contractEnd);
    const diffDays = Math.ceil((endDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) return { label: 'Expired', color: 'bg-red-100 text-red-700', isExpiring: true };
    if (diffDays <= 30)
      return {
        label: `Expiring (${diffDays}d)`,
        color: 'bg-amber-100 text-amber-700 font-semibold',
        isExpiring: true,
      };
    return { label: `Active (${diffDays}d left)`, color: 'bg-green-100 text-green-700', isExpiring: false };
  }

  function isLowToner(u: FleetUnit) {
    const levels = [
      u.toner_c ?? u.toner_percentage,
      u.toner_m ?? u.toner_percentage,
      u.toner_y ?? u.toner_percentage,
      u.toner_k ?? u.toner_percentage,
    ].filter((v): v is number => typeof v === 'number');
    return levels.some((v) => v <= 20);
  }

  function hasError(u: FleetUnit) {
    return Boolean(u.error_code && u.error_code.trim() !== '' && u.error_code !== 'Ready');
  }

  function formatLastSynced(unit: FleetUnit) {
    const raw = unit.updated_at || unit.created_at;
    if (!raw) return null;
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return null;

    const diffMins = Math.floor((Date.now() - date.getTime()) / 60000);
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHrs = Math.floor(diffMins / 60);
    if (diffHrs < 24) return `${diffHrs}h ago`;
    return date.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
  }

  function handleExportCSV() {
    const headers = [
      'Client Name',
      'Model',
      'Serial Number',
      'Location',
      'Plan',
      'Contract End',
      'Total Counter',
      'B&W Counter',
      'Color Counter',
      'Toner C %',
      'Toner M %',
      'Toner Y %',
      'Toner K %',
      'Waste Toner %',
      'Status',
      'Updated By',
      'Last Synced',
    ];

    const escapeCsv = (val: string | number | null | undefined) => {
      const str = val == null ? '' : String(val);
      return `"${str.replace(/"/g, '""')}"`;
    };

    const rows = filteredUnits.map((u) => [
      u.client_name,
      u.machine_model,
      u.serial_number,
      u.location,
      u.leasing_plan,
      u.contract_end || '',
      u.counter_total ?? 0,
      u.counter_black ?? 0,
      u.counter_color ?? 0,
      u.toner_c ?? u.toner_percentage ?? '',
      u.toner_m ?? u.toner_percentage ?? '',
      u.toner_y ?? u.toner_percentage ?? '',
      u.toner_k ?? u.toner_percentage ?? '',
      u.waste_toner ?? '',
      hasError(u) ? u.error_code : 'Ready',
      u.updated_by || '',
      u.updated_at || u.created_at || '',
    ]);

    const csvContent = [
      headers.map(escapeCsv).join(','),
      ...rows.map((r) => r.map(escapeCsv).join(',')),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const todayStr = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `msc_fleet_billing_${todayStr}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function handleExportPDF() {
    if (filteredUnits.length === 0) {
      alert('No units to print. Clear your search or filter first.');
      return;
    }

    const reportDate = new Date().toLocaleDateString('en-PH', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    const rowsHtml = filteredUnits
      .map(
        (u) => `
        <tr>
          <td>
            <div style="font-weight:700;color:#12315A;">${u.client_name || '-'}</div>
            <div style="font-size:11px;color:#475569;">${u.machine_model || '-'}</div>
            <div style="font-size:10px;color:#64748b;">${u.location || ''}</div>
          </td>
          <td style="font-family:monospace;font-size:11px;">
            <div>${u.serial_number || '-'}</div>
            <span style="display:inline-block;margin-top:3px;padding:1px 6px;font-size:9px;background:#F1F5F9;border-radius:4px;color:#334155;">
              ${u.leasing_plan || 'Full Lease'}
            </span>
          </td>
          <td style="font-family:monospace;font-size:12px;text-align:right;">
            <div style="font-weight:700;color:#12315A;">${(u.counter_total ?? 0).toLocaleString()}</div>
            <div style="font-size:10px;color:#64748b;">B&amp;W: ${(u.counter_black ?? 0).toLocaleString()}</div>
            <div style="font-size:10px;color:#5F8FC8;">Color: ${(u.counter_color ?? 0).toLocaleString()}</div>
          </td>
          <td style="font-size:11px;line-height:1.45;">
            C: <strong>${u.toner_c ?? u.toner_percentage ?? 0}%</strong> &nbsp;
            M: <strong>${u.toner_m ?? u.toner_percentage ?? 0}%</strong><br/>
            Y: <strong>${u.toner_y ?? u.toner_percentage ?? 0}%</strong> &nbsp;
            K: <strong>${u.toner_k ?? u.toner_percentage ?? 0}%</strong>
            ${
              u.waste_toner != null
                ? `<div style="font-size:10px;color:#64748b;margin-top:2px;">Waste: ${u.waste_toner}%</div>`
                : ''
            }
          </td>
          <td style="text-align:center;">
            <span style="display:inline-block;padding:3px 8px;border-radius:999px;font-size:10px;font-weight:600;${
              hasError(u)
                ? 'background:#FEF2F2;color:#B91C1C;border:1px solid #FECACA;'
                : 'background:#ECFDF5;color:#047857;border:1px solid #A7F3D0;'
            }">
              ${hasError(u) ? u.error_code : 'Ready'}
            </span>
            <div style="font-size:9px;color:#64748b;margin-top:4px;">
              ${formatLastSynced(u) ? `Synced: ${formatLastSynced(u)}` : ''}
            </div>
          </td>
        </tr>`
      )
      .join('');

    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) {
      alert('Please allow pop-ups in your browser to generate the PDF report.');
      return;
    }

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Metro Speedcom - Fleet Meter Reading Report (${reportDate})</title>
          <style>
            @page { size: A4; margin: 14mm; }
            * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
            body { margin: 0; color: #1E293B; background: #FFFFFF; }
            .header {
              display: flex;
              justify-content: space-between;
              align-items: flex-end;
              border-bottom: 3px solid #12315A;
              padding-bottom: 12px;
              margin-bottom: 18px;
            }
            .brand { color: #12315A; font-size: 20px; font-weight: 800; letter-spacing: 0.3px; }
            .sub { color: #5F8FC8; font-size: 11px; font-weight: 600; margin-top: 2px; }
            .address { color: #64748B; font-size: 10px; margin-top: 4px; }
            .meta { text-align: right; font-size: 11px; color: #475569; }
            .meta-title { font-size: 13px; font-weight: 700; color: #12315A; margin-bottom: 3px; }
            table { width: 100%; border-collapse: collapse; margin-top: 8px; }
            th {
              background: #12315A;
              color: #FFFFFF;
              font-size: 10px;
              text-transform: uppercase;
              letter-spacing: 0.4px;
              padding: 9px 10px;
              text-align: left;
            }
            th.right { text-align: right; }
            th.center { text-align: center; }
            td {
              padding: 10px;
              border-bottom: 1px solid #E2E8F0;
              vertical-align: top;
              font-size: 12px;
            }
            tr:nth-child(even) td { background: #F8FAFC; }
            .footer {
              margin-top: 24px;
              padding-top: 10px;
              border-top: 1px solid #CBD5E1;
              display: flex;
              justify-content: space-between;
              font-size: 10px;
              color: #64748B;
            }
            @media print {
              body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <div class="brand">METRO SPEEDCOM CORPORATION</div>
              <div class="sub">Copier &amp; IT Solutions Rental • Fleet Monitoring Report</div>
              <div class="address">3F CGI Bldg., #25 Gilmore Ave. cor. Aurora Blvd., New Manila, Quezon City</div>
            </div>
            <div class="meta">
              <div class="meta-title">METER READING &amp; STATUS SUMMARY</div>
              <div>Date Generated: <strong>${reportDate}</strong></div>
              <div>Units Included: <strong>${filteredUnits.length}</strong></div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th>Client &amp; Model</th>
                <th>Serial &amp; Plan</th>
                <th class="right">Billing Counter</th>
                <th>Toner Levels</th>
                <th class="center">Status</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>

          <div class="footer">
            <div>Prepared by: <strong>${session?.user?.email?.split('@')[0] || 'MSC Fleet Admin'}</strong></div>
            <div>System Generated • msc-manage-fleet.netlify.app</div>
          </div>

          <script>
            window.onload = function() {
              window.print();
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  }

  // Filter counts
  const lowTonerCount = units.filter(isLowToner).length;
  const errorCount = units.filter(hasError).length;
  const expiringCount = units.filter((u) => getContractStatus(u.contract_end).isExpiring).length;

  const filteredUnits = units.filter((u) => {
    const matchesSearch =
      u.client_name?.toLowerCase().includes(search.toLowerCase()) ||
      u.serial_number?.toLowerCase().includes(search.toLowerCase()) ||
      u.machine_model?.toLowerCase().includes(search.toLowerCase());

    if (!matchesSearch) return false;
    if (activeFilter === 'low_toner') return isLowToner(u);
    if (activeFilter === 'errors') return hasError(u);
    if (activeFilter === 'expiring') return getContractStatus(u.contract_end).isExpiring;
    return true;
  });

  // Loading session screen
  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F1F3F5]">
        <p className="text-sm text-slate-600">Checking session...</p>
      </div>
    );
  }

  // Login Gate
  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F1F3F5] p-4 font-sans">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm bg-white rounded-xl shadow-md p-6 border border-slate-200 space-y-4"
        >
          <div className="text-center">
            <h1 className="text-xl font-bold text-[#12315A]">MSC Fleet Monitor</h1>
            <p className="text-xs text-slate-500 mt-1">
              Sign in with your enrolled account
            </p>
          </div>

          {authError && (
            <p className="text-xs text-red-600 bg-red-50 p-2.5 rounded border border-red-200">
              {authError}
            </p>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1674C8]"
              placeholder="name@company.com"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1674C8]"
              placeholder="••••••••"
            />
          </div>

          <button
            type="submit"
            disabled={signingIn}
            className="w-full py-2 text-sm font-semibold text-white bg-[#12315A] hover:bg-[#1674C8] rounded-lg transition-colors disabled:opacity-60"
          >
            {signingIn ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 p-8 font-sans">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-wrap justify-between items-center gap-4 mb-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-800">Fleet Monitor</h1>
            <p className="text-sm text-slate-500">Live operational overview of client units</p>
          </div>
          <div className="flex flex-wrap gap-2.5 items-center">
            <input
              type="text"
              placeholder="Search client, serial, or model..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="px-4 py-2 border rounded-lg text-sm w-64 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <button
              onClick={handleExportCSV}
              className="px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
            >
              Export CSV
            </button>
            <button
              onClick={handleExportPDF}
              className="px-3.5 py-2 text-sm font-medium text-white bg-[#12315A] hover:bg-[#5F8FC8] rounded-lg transition-colors"
            >
              Export PDF
            </button>
            <button
              onClick={openAddModal}
              className="bg-teal-600 hover:bg-teal-700 text-white font-medium px-4 py-2 rounded-lg text-sm"
            >
              + Add Unit
            </button>
            <button
              onClick={handleLogout}
              className="px-3.5 py-2 text-sm font-medium text-[#12315A] border border-slate-300 rounded-lg hover:bg-slate-100"
            >
              Sign Out
            </button>
          </div>
        </div>

        {/* 1-Click Filter Chips */}
        <div className="flex flex-wrap gap-2 mb-5">
          {[
            { id: 'all' as FilterType, label: `All (${units.length})`, activeClass: 'bg-[#12315A] text-white border-[#12315A]' },
            { id: 'low_toner' as FilterType, label: `Low Toner ≤ 20% (${lowTonerCount})`, activeClass: 'bg-amber-600 text-white border-amber-600' },
            { id: 'errors' as FilterType, label: `Errors (${errorCount})`, activeClass: 'bg-red-600 text-white border-red-600' },
            { id: 'expiring' as FilterType, label: `Expiring ≤ 30d (${expiringCount})`, activeClass: 'bg-orange-600 text-white border-orange-600' },
          ].map((chip) => {
            const isActive = activeFilter === chip.id;
            return (
              <button
                key={chip.id}
                onClick={() => setActiveFilter(chip.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                  isActive
                    ? chip.activeClass
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {/* Fleet Table */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase bg-slate-50">
                <th className="p-4">Client & Model</th>
                <th className="p-4">Serial & Plan</th>
                <th className="p-4">Contract Status</th>
                <th className="p-4">CMYK Toner %</th>
                <th className="p-4">CMYK Drum %</th>
                <th className="p-4">Counter</th>
                <th className="p-4">Status</th>
                <th className="p-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredUnits.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400 text-sm">
                    No units match the current filter.
                  </td>
                </tr>
              ) : (
                filteredUnits.map((unit) => {
                  const contract = getContractStatus(unit.contract_end);
                  const isReady = !hasError(unit);
                  const lastSynced = formatLastSynced(unit);

                  return (
                    <tr key={unit.id} className="hover:bg-slate-50">
                      <td className="p-4">
                        <div className="font-semibold text-slate-800">{unit.client_name}</div>
                        <div className="text-xs text-slate-500">{unit.machine_model}</div>
                        {unit.location && (
                          <div className="text-[11px] text-slate-400 mt-0.5">{unit.location}</div>
                        )}
                        {unit.updated_by && (
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            By: {unit.updated_by.split('@')[0]}
                          </div>
                        )}
                      </td>
                      <td className="p-4">
                        <div className="text-slate-700 font-mono text-xs">{unit.serial_number}</div>
                        <span className="inline-block px-2 py-0.5 text-[10px] bg-slate-100 text-slate-600 rounded mt-1">
                          {unit.leasing_plan}
                        </span>
                      </td>
                      <td className="p-4">
                        <span className={`px-2 py-1 rounded text-xs ${contract.color}`}>{contract.label}</span>
                      </td>

                      {/* Toner CMYK Mini Bars + Waste Toner */}
                      <td className="p-4">
                        <div className="flex flex-col gap-1 w-28">
                          {[
                            { label: 'C', val: unit.toner_c ?? unit.toner_percentage ?? 0, color: 'bg-cyan-500' },
                            { label: 'M', val: unit.toner_m ?? unit.toner_percentage ?? 0, color: 'bg-pink-500' },
                            { label: 'Y', val: unit.toner_y ?? unit.toner_percentage ?? 0, color: 'bg-yellow-400' },
                            { label: 'K', val: unit.toner_k ?? unit.toner_percentage ?? 0, color: 'bg-slate-800' },
                          ].map((t) => (
                            <div key={t.label} className="flex items-center gap-1.5 text-[11px]">
                              <span className="w-3 font-semibold text-slate-600">{t.label}</span>
                              <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div className={`h-full ${t.color}`} style={{ width: `${t.val}%` }} />
                              </div>
                              <span className="w-7 text-right text-slate-500">{t.val}%</span>
                            </div>
                          ))}
                          {unit.waste_toner != null && (
                            <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-100 mt-0.5">
                              Waste:{' '}
                              <span
                                className={`font-semibold ${
                                  unit.waste_toner <= 15 ? 'text-red-600' : 'text-slate-700'
                                }`}
                              >
                                {unit.waste_toner}%
                              </span>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Drum CMYK Mini Bars */}
                      <td className="p-4">
                        <div className="flex flex-col gap-1 w-28">
                          {[
                            { label: 'C', val: unit.drum_c ?? unit.drum_life ?? 100, color: 'bg-cyan-500' },
                            { label: 'M', val: unit.drum_m ?? unit.drum_life ?? 100, color: 'bg-pink-500' },
                            { label: 'Y', val: unit.drum_y ?? unit.drum_life ?? 100, color: 'bg-yellow-400' },
                            { label: 'K', val: unit.drum_k ?? unit.drum_life ?? 100, color: 'bg-slate-800' },
                          ].map((d) => (
                            <div key={d.label} className="flex items-center gap-1.5 text-[11px]">
                              <span className="w-3 font-semibold text-slate-600">{d.label}</span>
                              <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div className={`h-full ${d.color}`} style={{ width: `${d.val}%` }} />
                              </div>
                              <span className="w-7 text-right text-slate-500">{d.val}%</span>
                            </div>
                          ))}
                        </div>
                      </td>

                      {/* Billing Counters (Total / B&W / Color) */}
                      <td className="p-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                        <div className="font-bold text-slate-800">{unit.counter_total?.toLocaleString() ?? 0}</div>
                        <div className="text-[11px] text-slate-500">B&amp;W: {unit.counter_black?.toLocaleString() ?? 0}</div>
                        <div className="text-[11px] text-cyan-700">Color: {unit.counter_color?.toLocaleString() ?? 0}</div>
                      </td>

                      {/* Status / Error Badge + Last Synced */}
                      <td className="p-4">
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border whitespace-nowrap ${
                            isReady
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                          }`}
                        >
                          {isReady ? 'Ready' : unit.error_code}
                        </span>
                        {lastSynced && (
                          <div className="text-[10px] text-slate-400 mt-1 whitespace-nowrap">
                            Synced: {lastSynced}
                          </div>
                        )}
                      </td>

                      {/* Action Buttons */}
                      <td className="p-4 text-right whitespace-nowrap space-x-2">
                        <button
                          onClick={() => openEditModal(unit)}
                          className="text-xs px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 text-slate-700"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => handleDeleteUnit(unit)}
                          className="text-xs px-2.5 py-1 rounded border border-red-200 hover:bg-red-50 text-red-600"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Unit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full p-6">
            <h2 className="text-lg font-bold mb-4 text-slate-800">
              {editingId ? 'Edit Machine Unit' : 'Add New Machine Unit'}
            </h2>
            <form onSubmit={handleSaveUnit} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-500 mb-1 block">Client Name</label>
                <input
                  required
                  type="text"
                  placeholder="e.g. Metro Speedcom Corp"
                  className="w-full border p-2 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  value={formData.client_name}
                  onChange={(e) => setFormData({ ...formData, client_name: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-500 mb-1 block">Machine Model</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Bizhub C360i"
                    className="w-full border p-2 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                    value={formData.machine_model}
                    onChange={(e) => setFormData({ ...formData, machine_model: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-500 mb-1 block">Serial Number</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. SN-884920"
                    className="w-full border p-2 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                    value={formData.serial_number}
                    onChange={(e) => setFormData({ ...formData, serial_number: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-500 mb-1 block">Location / Floor</label>
                  <input
                    type="text"
                    placeholder="e.g. Main Office - Manila"
                    className="w-full border p-2 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                    value={formData.location}
                    onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-500 mb-1 block">Leasing Plan</label>
                  <select
                    className="w-full border p-2 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                    value={formData.leasing_plan}
                    onChange={(e) => setFormData({ ...formData, leasing_plan: e.target.value })}
                  >
                    <option value="Full Lease">Full Lease</option>
                    <option value="Rent-to-Own">Rent-to-Own</option>
                    <option value="Cost-per-Page">Cost-per-Page</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-500 mb-1 block">Contract Start</label>
                  <input
                    type="date"
                    className="w-full border p-2 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                    value={formData.contract_start}
                    onChange={(e) => setFormData({ ...formData, contract_start: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-500 mb-1 block">Contract End</label>
                  <input
                    type="date"
                    className="w-full border p-2 rounded text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                    value={formData.contract_end}
                    onChange={(e) => setFormData({ ...formData, contract_end: e.target.value })}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border rounded-lg text-sm hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  disabled={loading}
                  type="submit"
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white font-medium rounded-lg text-sm"
                >
                  {loading ? 'Saving...' : editingId ? 'Update Unit' : 'Save Unit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}