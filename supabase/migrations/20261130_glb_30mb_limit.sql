-- Increase global-assets bucket limit to 30MB for Admin 3D .glb uploads
UPDATE storage.buckets
SET file_size_limit = 31457280,
    public = true
WHERE id = 'global-assets';
