import { z } from 'zod';

// Zod compiles object parsers with new Function() when the page allows it. The site's Content
// Security Policy does not (no 'unsafe-eval'), so turn that off everywhere instead of letting
// every page report a blocked eval. Import z from here, not from 'zod'.
z.config({ jitless: true });

export { z };
