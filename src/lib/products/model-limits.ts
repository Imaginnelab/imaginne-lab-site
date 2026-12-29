// The largest 3D model the store keeps (the storage project's own limit per file: 50 MB), and the
// largest one a page downloads by itself. A bigger model waits for the visitor to ask for it, so
// nobody spends tens of megabytes of mobile data just by opening a product.
export const MODEL_MAX_BYTES = 50 * 1024 * 1024;
export const MODEL_AUTO_LOAD_BYTES = 15 * 1024 * 1024;
export const autoLoadsModel = (bytes: number | null) => bytes !== null && bytes > 0 && bytes <= MODEL_AUTO_LOAD_BYTES;
