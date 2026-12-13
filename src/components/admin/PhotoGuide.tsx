import type { AdminDictionary } from '@/i18n/admin-dictionaries';

type Guide = AdminDictionary['products']['photoGuide'];

// How to photograph and fill in a product, folded away beside the photos: the format the site
// shows (4:5) first, then shooting, order, text, measurements and the 3D model.
export function PhotoGuide({ guide }: { guide: Guide }) {
  return <details className="photo-guide">
    <summary>
      <span className="photo-guide-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false"><rect x="6" y="3.5" width="12" height="15" rx="2" /><path d="M9 21h6M10 9.5l2 2 3-3.5" /></svg>
      </span>
      <span className="photo-guide-title">{guide.title}</span>
      <span className="photo-guide-badge">{guide.badge}</span>
      <svg className="photo-guide-chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" /></svg>
    </summary>
    <div className="photo-guide-body">
      <figure className="photo-guide-frame" aria-hidden="true"><span>4:5</span><small>1120 × 1400</small></figure>
      <div className="photo-guide-sections">
        {guide.sections.map((section) => {
          // A list written as "1. …", "2. …" is an order to follow: shown numbered, without the dots.
          const ordered = section.items.every((item) => /^\d+\.\s/.test(item));
          return <section key={section.title}>
            <h4>{section.title}</h4>
            {ordered ? <ol>{section.items.map((item) => <li key={item}>{item.replace(/^\d+\.\s/, '')}</li>)}</ol>
              : <ul>{section.items.map((item) => <li key={item}>{item}</li>)}</ul>}
          </section>;
        })}
      </div>
    </div>
  </details>;
}
