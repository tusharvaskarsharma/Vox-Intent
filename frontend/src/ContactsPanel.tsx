import { useRef, useState } from 'react';
import { Eye, EyeOff, Plus, Search, Send, Trash2, UserCheck } from 'lucide-react';
import { CopyButton } from './CopyButton';
import { IconSwap } from './IconSwap';

export type Contact = { _id?: string; name: string; walletAddress: string };
const emptyContact: Contact = { name: '', walletAddress: '' };

export function ContactsPanel({
  contacts,
  apiBase,
  token,
  signOut,
  onChange,
  onReload,
  onPick,
  message,
  setMessage,
}: {
  contacts: Contact[];
  apiBase: string;
  token: string;
  signOut: () => void;
  onChange: () => void;
  onReload: () => void;
  onPick: (name: string) => void;
  message: string;
  setMessage: (msg: string) => void;
}) {
  const passwordRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Contact>(emptyContact);
  const [review, setReview] = useState<{ contact: Contact; method: 'DELETE' | 'PUT' | 'POST' }>();
  const [showPassword, setShowPassword] = useState(false);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!review || busy) return;
    const password = passwordRef.current?.value;
    if (!password) {
      setMessage('Re-enter your operator password to confirm.');
      return;
    }
    passwordRef.current!.value = '';
    setShowPassword(false);
    setBusy(true);
    const { method, contact } = review;
    try {
      const res = await fetch(apiBase + '/api/contacts' + (contact._id ? '/' + contact._id : ''), {
        method,
        redirect: 'error',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          password,
          name: contact.name,
          walletAddress: contact.walletAddress,
          confirmedAddress: contact.walletAddress,
        }),
      });
      if (res.status === 401) return signOut();
      if (!res.ok) {
        setMessage((await res.json()).error || 'Unable to update contacts.');
        return;
      }
      setDraft(emptyContact);
      setReview(undefined);
      onChange();
      onReload();
      setMessage(method === 'DELETE' ? 'Contact removed.' : 'Contact saved.');
    } catch {
      setMessage('Could not save. Check your connection.');
    } finally {
      setBusy(false);
    }
  }

  const normalizedFilter = filter.trim().toLowerCase();
  const visible = normalizedFilter
    ? contacts.filter(
        (c) =>
          c.name.toLowerCase().includes(normalizedFilter) ||
          c.walletAddress.toLowerCase().includes(normalizedFilter)
      )
    : contacts;

  return (
    <div className="space-y-5">
      {review ? (
        <div role="region" aria-label="Confirm contact change" className="ui-panel anim-panel p-4 sm:p-5 space-y-3">
          <h3 className="font-semibold text-base text-text-primary">
            {review.method === 'DELETE' ? 'Remove' : review.method === 'PUT' ? 'Update' : 'Save'}{' '}
            {review.contact.name}?
          </h3>
          <p className="font-mono break-all text-xs sm:text-sm bg-surface border border-surface-border rounded-md px-3 py-2 text-text-primary">
            {review.contact.walletAddress}
          </p>
          <p className="text-xs text-text-secondary">
            Verify every character of the Sepolia address before confirming.
          </p>
          <div>
            <label htmlFor="contact-confirm-password" className="block text-sm font-medium text-text-primary">
              Operator password
            </label>
            <div className="relative mt-1.5">
              <input
                id="contact-confirm-password"
                ref={passwordRef}
                type={showPassword ? 'text' : 'password'}
                autoComplete="off"
                maxLength={256}
                className="input-field pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="pressable absolute right-1.5 top-1/2 -translate-y-1/2 p-2 rounded-md text-text-secondary hover:text-text-primary"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
              >
                <IconSwap
                  active={showPassword}
                  activeIcon={<EyeOff className="w-4 h-4" />}
                  inactiveIcon={<Eye className="w-4 h-4" />}
                />
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              className={review.method === 'DELETE' ? 'btn-danger' : 'btn-primary'}
              onClick={() => void save()}
            >
              {busy ? 'Saving…' : review.method === 'DELETE' ? 'Confirm removal' : 'Confirm address'}
            </button>
            <button
              type="button"
              disabled={busy}
              className="btn-secondary"
              onClick={() => {
                setReview(undefined);
                setShowPassword(false);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <form
          className="ui-panel p-4 grid grid-cols-1 sm:grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setMessage('');
            setReview({
              method: draft._id ? 'PUT' : 'POST',
              contact: {
                ...draft,
                name: draft.name.trim(),
                walletAddress: draft.walletAddress.trim(),
              },
            });
          }}
        >
          <div>
            <label htmlFor="contact-name" className="block text-xs font-medium text-text-secondary">
              Contact name
            </label>
            <input
              id="contact-name"
              className="input-field mt-1"
              required
              maxLength={64}
              placeholder="e.g. Rahul"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="contact-address" className="block text-xs font-medium text-text-secondary">
              Sepolia address
            </label>
            <input
              id="contact-address"
              className="input-field mt-1 font-mono text-sm"
              required
              pattern="0x[a-fA-F0-9]{40}"
              placeholder="0x…"
              value={draft.walletAddress}
              onChange={(e) => setDraft({ ...draft, walletAddress: e.target.value.trim() })}
            />
          </div>
          <div className="sm:col-span-2 flex flex-wrap items-center gap-2 pt-1">
            <button type="submit" className="btn-primary">
              <Plus className="w-4 h-4" aria-hidden="true" />
              {draft._id ? 'Review changes' : 'Add contact'}
            </button>
            {draft._id && (
              <button type="button" className="btn-secondary" onClick={() => setDraft(emptyContact)}>
                Cancel edit
              </button>
            )}
          </div>
        </form>
      )}

      {message && (
        <p className="text-sm font-medium text-text-primary px-3 py-2 rounded-lg bg-surface-muted border border-surface-border" role="status">
          {message}
        </p>
      )}

      {contacts.length > 3 && (
        <div className="relative">
          <Search className="w-4 h-4 text-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            aria-label="Filter contacts"
            placeholder="Filter by name or 0x address…"
            className="input-field pl-10"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      )}

      {contacts.length === 0 ? (
        <div role="status" className="ui-panel p-8 text-center space-y-1.5">
          <UserCheck className="w-8 h-8 mx-auto text-text-secondary" aria-hidden="true" />
          <p className="text-sm font-medium text-text-primary">No saved contacts yet</p>
          <p className="text-xs text-text-secondary">
            Add verified Sepolia addresses above before sending funds by voice or text.
          </p>
        </div>
      ) : visible.length === 0 ? (
        <p role="status" className="text-sm text-text-secondary py-4 text-center">
          No contacts match &ldquo;{filter}&rdquo;.
        </p>
      ) : (
        <ul className="divide-y divide-surface-border border border-surface-border rounded-lg">
          {visible.map((c, idx) => (
            <li
              key={c._id}
              className="anim-row p-4 flex flex-col gap-3"
              style={{ animationDelay: `${Math.min(idx * 40, 240)}ms` }}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <strong className="text-base text-text-primary break-all">{c.name}</strong>
                  <p className="font-mono text-xs sm:text-sm text-text-secondary break-all mt-1">
                    {c.walletAddress}
                  </p>
                </div>
                <CopyButton value={c.walletAddress} label={`${c.name} address`} />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!!review}
                  className="btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
                  onClick={() => onPick(c.name)}
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  Draft transfer
                </button>
                <button
                  type="button"
                  disabled={!!review}
                  className="btn-ghost min-h-[38px] px-3 py-1.5 text-xs"
                  onClick={() => {
                    setDraft(c);
                    setMessage('');
                  }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={!!review}
                  className="btn-ghost min-h-[38px] px-3 py-1.5 text-xs text-danger hover:text-danger"
                  onClick={() => setReview({ contact: c, method: 'DELETE' })}
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
