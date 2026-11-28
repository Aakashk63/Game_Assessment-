import { FormEvent, useState } from 'react';
import { School, ShieldCheck } from 'lucide-react';

interface LicenseEntryProps {
  onVerify: (key: string) => Promise<boolean>;
  customError?: string | null;
}

export function LicenseEntry({ onVerify, customError }: LicenseEntryProps) {
  const [keyInput, setKeyInput] = useState('');
  const [hasError, setHasError] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = keyInput.trim().toUpperCase();
    if (cleaned.length !== 8) {
      setHasError(true);
      return;
    }
    setLoading(true);
    setHasError(false);
    try {
      const ok = await onVerify(cleaned);
      if (!ok) setHasError(true);
    } catch {
      setHasError(true);
    } finally {
      setLoading(false);
    }
  };

  const errorMessage = customError || (hasError ? 'Please enter a valid 8-character key (e.g. DEMO2026)' : null);

  return (
    <div className="flex-1 flex flex-col justify-between min-h-0 bg-slate-50">
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="bg-white p-8 md:p-14 rounded-[2rem] md:rounded-[3rem] shadow-2xl border border-slate-100 w-full max-w-lg text-center">
          <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl md:rounded-3xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-6 md:mb-8 shadow-inner">
            <ShieldCheck size={34} />
          </div>

          <h2 className="text-2xl md:text-3xl font-bold text-slate-800 uppercase tracking-tight mb-2">
            Activation Required
          </h2>
          <p className="text-slate-500 text-xs md:text-sm font-medium mb-7 leading-relaxed">
            Please enter your 8-digit school license key to access the EduGames arena.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <input
              type="text"
              maxLength={8}
              value={keyInput}
              onChange={(e) => {
                setKeyInput(e.target.value.toUpperCase());
                setHasError(false);
              }}
              placeholder="X X X X X X X X"
              aria-label="8-digit school license key"
              className="w-full py-4 px-5 bg-slate-50 border-2 border-slate-200 rounded-2xl text-center text-lg md:text-xl font-bold tracking-[0.35em] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 transition-colors"
            />

            {errorMessage && (
              <p className="text-xs font-bold text-red-500">{errorMessage}</p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-4 md:py-5 bg-blue-600 text-white rounded-xl md:rounded-2xl font-bold text-base md:text-lg shadow-xl shadow-blue-100 hover:scale-[1.02] active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Verifying...' : 'Activate License'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => onVerify('DEMO2026')}
            className="mt-4 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
          >
            Use Demo Key (DEMO2026)
          </button>

          <div className="mt-8 flex items-center justify-center gap-2 text-slate-400 text-[10px] font-bold uppercase tracking-[0.2em]">
            <School size={14} />
            <span>EduGames for Schools</span>
          </div>
        </div>
      </div>

      <footer className="h-10 bg-white border-t border-slate-100 px-6 flex items-center justify-between text-[10px] font-bold tracking-widest uppercase text-slate-400 shrink-0">
        <span>© 2026 EduGames Arena</span>
        <span className="text-blue-500">V1.9.3-STABLE</span>
      </footer>
    </div>
  );
}

