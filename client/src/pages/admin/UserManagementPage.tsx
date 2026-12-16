import { useEffect, useState } from 'react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch } from '../../lib/api';
import { StatusPill } from '../../components/ui/StatusPill';

interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: string;
  status: 'ACTIVE' | 'SUSPENDED';
  city: string;
  ghuruCoins: number;
  _count: { bookings: number };
}

export function UserManagementPage() {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [q, setQ] = useState('');

  const load = async (search = q) => {
    const res = await apiFetch<{ users: AdminUserRow[] }>(
      `/admin/users${search ? `?q=${encodeURIComponent(search)}` : ''}`
    ).catch(() => ({ users: [] }));
    setUsers(res.users);
  };

  useEffect(() => {
    load('');
  }, []);

  const toggleStatus = async (user: AdminUserRow) => {
    const nextStatus = user.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    await apiFetch(`/admin/users/${user.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    load();
  };

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">User Management</h1>
          <p className="font-body text-body-md text-muted-text">
            Manage registered accounts in PostgreSQL across roles &amp; cities.
          </p>
        </div>
        <div className="flex gap-xs">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, email, city..."
            className="h-[44px] px-sm rounded-md border border-border-line bg-card-surface"
          />
          <button
            type="button"
            onClick={() => load(q)}
            className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md"
          >
            Search
          </button>
        </div>
      </div>

      <section className="bg-card-surface border border-border-line rounded-lg overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-border-line bg-page-bg font-label text-label-sm uppercase text-muted-text">
              <th className="p-md">User</th>
              <th className="p-md">Role</th>
              <th className="p-md">City</th>
              <th className="p-md">Bookings</th>
              <th className="p-md">Coins</th>
              <th className="p-md">Status</th>
              <th className="p-md">Action</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-b border-border-line last:border-b-0">
                <td className="p-md">
                  <p className="font-label text-label-lg text-main-text">{u.name}</p>
                  <p className="font-body text-label-sm text-muted-text">{u.email}</p>
                </td>
                <td className="p-md"><StatusPill label={u.role} tone="purple" /></td>
                <td className="p-md font-body text-body-md">{u.city}</td>
                <td className="p-md font-price tabular-nums">{u._count.bookings}</td>
                <td className="p-md font-price tabular-nums">{u.ghuruCoins}</td>
                <td className="p-md">
                  <StatusPill label={u.status} tone={u.status === 'ACTIVE' ? 'success' : 'error'} />
                </td>
                <td className="p-md">
                  {u.role !== 'ADMIN' && (
                    <button
                      type="button"
                      onClick={() => toggleStatus(u)}
                      className="min-h-[36px] px-sm rounded-md border border-border-line font-label text-label-sm hover:border-electric-purple"
                    >
                      {u.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </AdminLayout>
  );
}
