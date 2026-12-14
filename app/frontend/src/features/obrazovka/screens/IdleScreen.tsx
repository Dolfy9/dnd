/* Prázdná obrazovka: titul Montelien + jemný oheň/vinětace. */
export function IdleScreen({ title }: { title?: string }) {
  return (
    <div className="obr-idle-screen">
      <div className="obr-ember" aria-hidden><i /><i /><i /><i /><i /><i /><i /><i /></div>
      <h1 className="obr-logo">Montelien</h1>
      {title && <div className="obr-subtitle">{title}</div>}
    </div>
  );
}
