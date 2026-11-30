declare module "pdfmake/build/pdfmake" {
    type OutputDocument = {
        download: (fileName?: string) => Promise<void>;
        getBlob: () => Promise<Blob>;
    };
    const pdfMake: {
        addVirtualFileSystem: (vfs: Record<string, string>) => void;
        createPdf: (definition: object) => OutputDocument;
    };
    export default pdfMake;
}

declare module "pdfmake/build/vfs_fonts" {
    const vfs: Record<string, string>;
    export default vfs;
}
