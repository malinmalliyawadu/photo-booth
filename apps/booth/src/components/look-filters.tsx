import { FILTERS, svgFilterId, svgSteps } from "@booth/core";

/** The graded looks as SVG filters, once on every page, where `cssFilter` points. */
export function LookFilters() {
  return (
    <svg aria-hidden width="0" height="0" className="absolute">
      {FILTERS.filter((f) => f.look.grade).map(({ id, look }) => (
        <filter key={id} id={svgFilterId(id)} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
          {svgSteps(look).map((step, i) =>
            "matrix" in step ? (
              <feColorMatrix key={i} type="matrix" values={step.matrix} />
            ) : (
              <feComponentTransfer key={i}>
                <feFuncR type="table" tableValues={step.tables[0]} />
                <feFuncG type="table" tableValues={step.tables[1]} />
                <feFuncB type="table" tableValues={step.tables[2]} />
              </feComponentTransfer>
            ),
          )}
        </filter>
      ))}
    </svg>
  );
}
