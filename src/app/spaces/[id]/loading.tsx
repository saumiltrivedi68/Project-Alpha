/** Shown while a space loads: the shape of the page, so nothing jumps when it arrives. */
export default function Loading() {
  return (
    <div className="shell" aria-busy="true" aria-label="Loading the space">
      <div className="side skelSide" aria-hidden="true">
        <span className="skel" style={{ width: 120, height: 28 }} />
        <span className="skel" style={{ width: 160, height: 36 }} />
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className="skel" style={{ width: 150 - (i % 3) * 20, height: 18 }} />
        ))}
      </div>
      <div className="shellBody">
        <div className="pageHead" aria-hidden="true">
          <span className="skel" style={{ width: 160, height: 32 }} />
        </div>
        <div className="main" aria-hidden="true">
          <span className="skel" style={{ width: '50%', height: 20 }} />
          <div className="skelRow">
            {Array.from({ length: 5 }, (_, i) => (
              <span key={i} className="skel" style={{ height: 116 }} />
            ))}
          </div>
          <span className="skel" style={{ height: 220 }} />
        </div>
        <p className="sr-only" role="status">
          Loading the space…
        </p>
      </div>
    </div>
  );
}
