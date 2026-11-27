import { useEffect, useRef, useState } from 'react';
import { MailCheck, MailWarning } from 'lucide-react';
import { logger } from '../utils/logger';
import { toError } from '../utils/type-guards';

type Status = 'checking' | 'verified' | 'unverified' | 'unknown';

interface ForwardingEmailVerificationProps {
  // The saved forwarding address; nothing is shown until there is one
  email: string | null;
}

interface VerificationResponse {
  success?: boolean;
  verified?: boolean;
  alreadyVerified?: boolean;
  error?: string;
  reason?: string;
  retryAfterSeconds?: number;
  attemptsRemaining?: number;
}

// Mirrors the server limits so a reopened popup can pick up where it left off
const CODE_TTL_MS = 15 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const PENDING_KEY = 'forwardingVerificationPending';

interface PendingVerification {
  email: string;
  sentAt: number;
  cooldownUntil: number;
  wrongAttempts: number;
}

async function readPending(email: string): Promise<PendingVerification | null> {
  try {
    const result = await chrome.storage?.local?.get(PENDING_KEY);
    const pending = result?.[PENDING_KEY] as PendingVerification | undefined;
    if (!pending || pending.email !== email || Date.now() - pending.sentAt >= CODE_TTL_MS) {
      if (pending) await clearPending();
      return null;
    }
    return pending;
  } catch (err) {
    logger.error('ForwardingVerification', 'Failed to read pending verification', toError(err));
    return null;
  }
}

async function writePending(pending: PendingVerification): Promise<void> {
  try {
    await chrome.storage?.local?.set({ [PENDING_KEY]: pending });
  } catch (err) {
    logger.error('ForwardingVerification', 'Failed to save pending verification', toError(err));
  }
}

async function clearPending(): Promise<void> {
  try {
    await chrome.storage?.local?.remove(PENDING_KEY);
  } catch (err) {
    logger.error('ForwardingVerification', 'Failed to clear pending verification', toError(err));
  }
}

function describeFailure(response: VerificationResponse | undefined, fallback: string): string {
  if (!response?.error) {
    return fallback;
  }
  if (typeof response.retryAfterSeconds === 'number') {
    const minutes = Math.ceil(response.retryAfterSeconds / 60);
    const wait = response.retryAfterSeconds < 60 ? `${response.retryAfterSeconds} seconds` : `${minutes} minutes`;
    return `${response.error} Try again in about ${wait}.`;
  }
  if (typeof response.attemptsRemaining === 'number') {
    const left = response.attemptsRemaining;
    if (left === 0) {
      return `${response.error} No attempts left. Send a new code.`;
    }
    return `${response.error} ${left} ${left === 1 ? 'attempt' : 'attempts'} left.`;
  }
  return response.error;
}

/**
 * Burner emails only forward to an address the user has confirmed with a code sent to that inbox.
 * The address itself always comes from Settings, this component only drives the confirmation.
 */
export function ForwardingEmailVerification({ email }: ForwardingEmailVerificationProps) {
  const [status, setStatus] = useState<Status>('checking');
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [wrongAttempts, setWrongAttempts] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const sentAtRef = useRef(0);

  // Tick once a second while the resend cooldown is running
  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    setNow(Date.now());
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= cooldownUntil) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownUntil]);

  // A different address starts over: its code and status are unrelated to the previous one
  useEffect(() => {
    setCodeSent(false);
    setCode('');
    setMessage(null);
    setError(null);
    setCooldownUntil(0);
    setWrongAttempts(0);
    sentAtRef.current = 0;

    if (!email) {
      setStatus('unknown');
      void clearPending();
      return;
    }

    let cancelled = false;
    setStatus('checking');

    // A code may already be waiting from before the popup was closed
    const restorePending = async () => {
      const pending = await readPending(email);
      if (cancelled || !pending) return;
      sentAtRef.current = pending.sentAt;
      setCodeSent(true);
      setCooldownUntil(pending.cooldownUntil);
      setWrongAttempts(pending.wrongAttempts);
    };

    (async () => {
      try {
        const response: VerificationResponse | undefined = await chrome.runtime.sendMessage({
          type: 'GET_FORWARDING_VERIFICATION_STATUS',
        });
        if (cancelled) return;
        if (response?.success && response.verified) {
          setStatus('verified');
          void clearPending();
        } else if (response?.success) {
          setStatus('unverified');
          await restorePending();
        } else {
          // Keep the section visible so the user can still request a code
          setStatus('unverified');
          setError(describeFailure(response, 'Could not check the verification status. You can still send a code.'));
          await restorePending();
        }
      } catch (err) {
        if (cancelled) return;
        logger.error('ForwardingVerification', 'Failed to check verification status', toError(err));
        setStatus('unverified');
        setError('Could not check the verification status. You can still send a code.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [email]);

  if (!email || status === 'unknown') {
    return null;
  }

  if (status === 'checking') {
    return null;
  }

  if (status === 'verified') {
    return (
      <p
        className="mb-3 flex items-center gap-1.5 text-xs text-green-700 dark:text-green-400"
        data-testid="forwarding-verified"
      >
        <MailCheck className="w-4 h-4" aria-hidden="true" />
        Verified. Burner emails will forward to this address.
      </p>
    );
  }

  const sendCode = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    setMessage(null);

    try {
      const response: VerificationResponse | undefined = await chrome.runtime.sendMessage({
        type: 'SEND_FORWARDING_VERIFICATION',
      });

      if (response?.success && response.alreadyVerified) {
        setStatus('verified');
      } else if (response?.success) {
        const sentAt = Date.now();
        const until = sentAt + RESEND_COOLDOWN_MS;
        sentAtRef.current = sentAt;
        setCodeSent(true);
        setCode('');
        setWrongAttempts(0);
        setCooldownUntil(until);
        setMessage('Code sent. Check your inbox (and spam folder). It expires in 15 minutes.');
        await writePending({ email, sentAt, cooldownUntil: until, wrongAttempts: 0 });
      } else if (response?.reason === 'cooldown' && typeof response.retryAfterSeconds === 'number') {
        // A code went out moments ago: show the countdown and keep the code box open
        const until = Date.now() + response.retryAfterSeconds * 1000;
        const sentAt = sentAtRef.current || until - RESEND_COOLDOWN_MS;
        sentAtRef.current = sentAt;
        setCodeSent(true);
        setCooldownUntil(until);
        setMessage('A code was sent a moment ago. Check your inbox (and spam folder).');
        await writePending({ email, sentAt, cooldownUntil: until, wrongAttempts });
      } else {
        setError(describeFailure(response, 'Could not send the code. Please try again.'));
      }
    } catch (err) {
      logger.error('ForwardingVerification', 'Failed to send verification code', toError(err));
      setError('Could not send the code. Please try again.');
    } finally {
      setIsBusy(false);
    }
  };

  const confirmCode = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    setMessage(null);

    try {
      const response: VerificationResponse | undefined = await chrome.runtime.sendMessage({
        type: 'CONFIRM_FORWARDING_VERIFICATION',
        data: { code: code.trim() },
      });

      if (response?.success) {
        setStatus('verified');
        await clearPending();
      } else {
        setError(describeFailure(response, 'Could not confirm the code. Please try again.'));
        if (response?.error && email) {
          const wrong =
            typeof response.attemptsRemaining === 'number'
              ? MAX_ATTEMPTS - response.attemptsRemaining
              : wrongAttempts + 1;
          setWrongAttempts(wrong);
          const sentAt = sentAtRef.current;
          if (sentAt && Date.now() - sentAt < CODE_TTL_MS) {
            await writePending({ email, sentAt, cooldownUntil, wrongAttempts: wrong });
          }
        }
      }
    } catch (err) {
      logger.error('ForwardingVerification', 'Failed to confirm verification code', toError(err));
      setError('Could not confirm the code. Please try again.');
    } finally {
      setIsBusy(false);
    }
  };

  const cooldownSeconds = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));
  const codeIsComplete = /^\d{6}$/.test(code.trim());

  return (
    <div
      className="mb-3 p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg"
      data-testid="forwarding-unverified"
    >
      <div className="flex items-start gap-2">
        <MailWarning className="w-4 h-4 mt-0.5 text-amber-600 dark:text-amber-400 flex-shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-0 space-y-2">
          <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
            Confirm this address to start forwarding
          </p>
          <p className="text-xs text-amber-800 dark:text-amber-300">
            We email a 6-digit code to this address. Burner emails can only be created once you enter it.
          </p>

          {codeSent && (
            <div className="space-y-2">
              <label htmlFor="forwarding-verification-code" className="sr-only">
                6-digit verification code
              </label>
              <input
                id="forwarding-verification-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="123456"
                disabled={isBusy}
                className="w-full px-3 py-2 text-sm font-mono tracking-widest border border-amber-300 dark:border-amber-700 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:ring-2 focus:ring-amber-500 focus:border-transparent"
              />
              <button
                type="button"
                onClick={confirmCode}
                disabled={isBusy || !codeIsComplete}
                className="w-full px-4 py-2 text-sm font-medium text-white bg-blue-600 dark:bg-blue-500 hover:bg-blue-700 dark:hover:bg-blue-600 disabled:bg-gray-300 dark:disabled:bg-gray-600 disabled:cursor-not-allowed rounded-lg transition-colors"
              >
                {isBusy ? 'Checking...' : 'Confirm code'}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={sendCode}
            disabled={isBusy || cooldownSeconds > 0}
            className={
              codeSent
                ? 'text-xs font-medium text-blue-700 dark:text-blue-300 hover:underline disabled:opacity-50'
                : 'w-full px-4 py-2 text-sm font-medium text-white bg-blue-600 dark:bg-blue-500 hover:bg-blue-700 dark:hover:bg-blue-600 disabled:bg-gray-300 dark:disabled:bg-gray-600 disabled:cursor-not-allowed rounded-lg transition-colors'
            }
          >
            {codeSent
              ? cooldownSeconds > 0
                ? `Send a new code (${cooldownSeconds}s)`
                : 'Send a new code'
              : isBusy ? 'Sending...' : 'Send verification code'}
          </button>

          {message && (
            <p className="text-xs text-green-700 dark:text-green-400" role="status">
              {message}
            </p>
          )}
          {error && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
