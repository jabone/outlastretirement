// @vitest-environment jsdom
//
// Offline support + Local-Only Mode (changelog 115). Three surfaces, one
// promise: the app keeps working without a network, and Local-Only Mode
// makes "no requests" enforced. The service worker itself can't run in
// jsdom, so registration is exercised only for its failure-safety (initPWA
// must never throw where the virtual module doesn't resolve -- which is
// exactly vitest's situation); the store, the guard, and the three UI
// pieces carry the behavioral coverage.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import OfflineIndicator, { COLLAPSE_AFTER_MS, RECHECK_MS } from '../../components/OfflineIndicator';
import UpdateToast from '../../components/UpdateToast';
import LocalOnlyBanner from '../../components/LocalOnlyBanner';
import { _setPWAState, initPWA, getPWAState } from '../../utils/pwa';
import {
  isLocalOnlyMode, setLocalOnlyMode, assertNetworkAllowed, LocalOnlyModeError,
} from '../../utils/localOnlyMode';

afterEach(() => {
  cleanup();
  setLocalOnlyMode(false);
  _setPWAState({ offlineReady: false, needRefresh: false }, null);
});

const goOffline = () => {
  Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
  window.dispatchEvent(new Event('offline'));
};
const goOnline = () => {
  Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
  window.dispatchEvent(new Event('online'));
};

describe('OfflineIndicator', () => {
  // The badge checks "offline" with one request for this site's own
  // robots.txt before it shows (changelog 518). These stand-ins answer it:
  // a real loss of connection fails the request, a wrong browser flag lets it through.
  const noNetwork = () => vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
  const network = () => vi.spyOn(globalThis, 'fetch').mockResolvedValue({ status: 200, ok: true });
  // Lets the check's promise settle.
  const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('renders nothing while online, appears when the connection is really gone, and leaves when back online', async () => {
    noNetwork();
    goOnline();
    render(<OfflineIndicator />);
    expect(screen.queryByRole('status')).toBeNull();
    act(goOffline);
    await settle();
    expect(screen.getByRole('status')).toHaveTextContent(/everything still works/i);
    // The Live Pricing exception must be stated right on the badge.
    expect(screen.getByRole('status')).toHaveTextContent(/Live Pricing/i);
    act(goOnline);
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('does not show when the browser says offline but the site still answers', async () => {
    const f = network();
    goOnline();
    render(<OfflineIndicator />);
    act(goOffline);
    await settle();
    expect(screen.queryByRole('status')).toBeNull();
    // The check asks this site's own file, never cached, with nothing else in it.
    expect(f).toHaveBeenCalledWith(expect.stringMatching(/^\/robots\.txt\?online-check=\d+$/), { method: 'HEAD', cache: 'no-store' });
  });
  it('a page opened while the browser wrongly says offline shows nothing', async () => {
    network();
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    render(<OfflineIndicator />);
    await settle();
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('the badge goes away on a later check once the site answers again', async () => {
    vi.useFakeTimers();
    try {
      const f = noNetwork();
      goOnline();
      render(<OfflineIndicator />);
      act(goOffline);
      await settle();
      expect(screen.getByRole('status')).toBeInTheDocument();
      f.mockResolvedValue({ status: 200, ok: true });
      await act(async () => { vi.advanceTimersByTime(RECHECK_MS); });
      await settle();
      expect(screen.queryByRole('status')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it('in Local-Only Mode it makes no request and takes the browser at its word', async () => {
    const f = network();
    setLocalOnlyMode(true);
    goOnline();
    render(<OfflineIndicator />);
    act(goOffline);
    await settle();
    expect(f).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(/everything still works/i);
  });
  it('shrinks to an Offline pill by itself or on Minimize, and the pill opens it again', async () => {
    vi.useFakeTimers();
    try {
      noNetwork();
      goOnline();
      render(<OfflineIndicator />);
      act(goOffline);
      await settle();
      expect(screen.getByRole('status')).toHaveTextContent(/everything still works/i);
      act(() => { vi.advanceTimersByTime(COLLAPSE_AFTER_MS); });
      expect(screen.getByRole('status')).not.toHaveTextContent(/lives on this device/i);
      fireEvent.click(screen.getByRole('button', { name: /Show details/i }));
      expect(screen.getByRole('status')).toHaveTextContent(/lives on this device/i);
      fireEvent.click(screen.getByRole('button', { name: /Minimize offline notice/i }));
      expect(screen.getByRole('button', { name: /Show details/i })).toBeInTheDocument();
      // A fresh loss of connection shows the card in full again.
      act(goOnline);
      act(goOffline);
      await settle();
      expect(screen.getByRole('status')).toHaveTextContent(/lives on this device/i);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('UpdateToast', () => {
  it('shows the offline-ready toast once precaching completes, and it can be dismissed', () => {
    render(<UpdateToast />);
    expect(screen.queryByRole('status')).toBeNull();
    act(() => _setPWAState({ offlineReady: true }));
    expect(screen.getByRole('status')).toHaveTextContent(/Ready to work offline/i);
    fireEvent.click(screen.getByLabelText('Dismiss offline notice'));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows the update notice when a new version waits, and Reload invokes the service-worker update', () => {
    const update = vi.fn();
    render(<UpdateToast />);
    act(() => _setPWAState({ needRefresh: true }, update));
    expect(screen.getByRole('status')).toHaveTextContent(/new version/i);
    fireEvent.click(screen.getByRole('button', { name: /Reload now/i }));
    expect(update).toHaveBeenCalledWith(true);
  });

  it('the update notice outranks the offline-ready toast when both are pending', () => {
    render(<UpdateToast />);
    act(() => _setPWAState({ offlineReady: true, needRefresh: true }));
    expect(screen.getByRole('status')).toHaveTextContent(/new version/i);
  });
});

describe('initPWA', () => {
  it('never throws where the virtual module cannot resolve (vitest is exactly that environment)', async () => {
    await expect(initPWA()).resolves.toBeUndefined();
    expect(getPWAState()).toEqual({ offlineReady: false, needRefresh: false });
  });
});

describe('Local-Only Mode', () => {
  it('persists to localStorage and the banner follows the flag live, with a working Turn off', () => {
    render(<LocalOnlyBanner />);
    expect(screen.queryByRole('status')).toBeNull();
    act(() => setLocalOnlyMode(true));
    expect(localStorage.getItem('cfe_local_only_mode')).toBe('1');
    expect(screen.getByRole('status')).toHaveTextContent(/Local-Only Mode is on/i);
    fireEvent.click(screen.getByRole('button', { name: /Turn off/i }));
    expect(isLocalOnlyMode()).toBe(false);
    expect(localStorage.getItem('cfe_local_only_mode')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  // The Live Pricing fetch client's own Local-Only checks are tested in the
  // Premium repo (test/modules/holdings/localOnly.test.js); the Premium
  // module loader's are in premium/remoteLoader.test.jsx.
  it('assertNetworkAllowed refuses while on and passes while off', () => {
    expect(() => assertNetworkAllowed()).not.toThrow();
    setLocalOnlyMode(true);
    expect(() => assertNetworkAllowed()).toThrow(LocalOnlyModeError);
  });
});
