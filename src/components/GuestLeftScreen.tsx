interface GuestLeftScreenProps {
  onRejoin: () => void;
}

export function GuestLeftScreen({onRejoin}: GuestLeftScreenProps) {
  return (
    <main className="flex min-h-full w-full flex-col items-center justify-center bg-[#0B0D11] px-6 text-center">
      <h1 className="text-2xl font-semibold tracking-tight text-white">You left the meeting</h1>
      <button
        type="button"
        onClick={onRejoin}
        className="mt-6 min-h-[48px] min-w-[160px] rounded-xl bg-[#4F7CFF] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#3F6DF5] active:scale-[0.98]"
      >
        Rejoin
      </button>
    </main>
  );
}
