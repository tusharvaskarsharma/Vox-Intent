import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { ContactsPanel, type Contact } from './ContactsPanel';
import { HistoryPanel, type HistoryEntry } from './HistoryPanel';

export function Directory({
  page,
  apiBase,
  token,
  onChange,
  signOut,
  onPick,
}: {
  signOut: () => void;
  onPick: (name: string) => void;
  page: 'Contacts' | 'History';
  apiBase: string;
  token: string;
  onChange: () => void;
}) {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, reload] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    const headers = { Authorization: 'Bearer ' + token };
    async function load() {
      const res = await fetch(apiBase + '/api/' + page.toLowerCase(), {
        headers,
        signal: ctrl.signal,
        redirect: 'error',
      });
      if (res.status === 401) return signOut();
      if (!res.ok) throw Error();
      const rows = await res.json();
      if (page === 'Contacts') setContacts(rows);
      else setHistory(rows);
    }
    load()
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setMessage('Could not load ' + page.toLowerCase() + '. Try again.');
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [apiBase, page, revision, token, signOut]);

  function triggerReload() {
    setLoading(true);
    reload((n) => n + 1);
  }

  return (
    <section aria-labelledby="directory-heading" className="ui-card p-5 sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="directory-heading" className="text-xl font-bold text-text-primary">
          {page}
        </h2>
        <button
          type="button"
          className="btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
          onClick={triggerReload}
          disabled={loading}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="space-y-3" aria-busy="true" aria-label={`Loading ${page.toLowerCase()}`}>
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-16 rounded-lg bg-surface-muted animate-pulse" />
          ))}
        </div>
      ) : page === 'Contacts' ? (
        <ContactsPanel
          contacts={contacts}
          apiBase={apiBase}
          token={token}
          signOut={signOut}
          onChange={onChange}
          onReload={triggerReload}
          onPick={onPick}
          message={message}
          setMessage={setMessage}
        />
      ) : (
        <HistoryPanel
          history={history}
          apiBase={apiBase}
          token={token}
          signOut={signOut}
          onReload={triggerReload}
          message={message}
          setMessage={setMessage}
        />
      )}
    </section>
  );
}
