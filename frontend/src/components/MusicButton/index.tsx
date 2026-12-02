import { useMusic } from "../MusicProvider";

/** Speaker with waves (on) or a slash (off): the state shows by shape, not colour alone. */
function SpeakerIcon({ on }: { on: boolean }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className="h-5 w-5"
      data-icon={on ? "music-on" : "music-off"}
    >
      <path d="M11 5 6 9H3v6h3l5 4V5z" />
      {on ? (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.5 5.5a9 9 0 0 1 0 13" />
        </>
      ) : (
        <path d="m16 9 6 6m0-6-6 6" />
      )}
    </svg>
  );
}

/**
 * Background music on/off (Requirement 19.9). Icon only. The click handler calls the
 * engine synchronously through `toggle`, because a context may only start inside a click.
 */
export default function MusicButton() {
  const { on, toggle } = useMusic();
  return (
    <button
      type="button"
      aria-label="Background music"
      aria-pressed={on}
      title={on ? "Music on" : "Music off"}
      onClick={toggle}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-plastic-500/40 bg-plum-800 text-plastic-300 hover:bg-plum-900 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-lcd-green"
    >
      <SpeakerIcon on={on} />
    </button>
  );
}
