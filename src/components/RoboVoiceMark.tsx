import mark from '../assets/robovoice-mark.svg?inline';

export function RoboVoiceMark({ className }: { className?: string }) {
  return <img src={mark} alt="" width={48} height={48} className={className} />;
}
