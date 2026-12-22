-- Add a protected developer role for safe UI/configuration work.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum
    WHERE enumlabel = 'developer'
      AND enumtypid = 'user_role'::regtype
  ) THEN
    ALTER TYPE user_role ADD VALUE 'developer';
  END IF;
END $$;

INSERT INTO settings (key, value, description) VALUES
  ('ui_primary_hsl', '142 76% 36%', 'Developer Studio primary brand color in HSL format'),
  ('ui_sidebar_title', 'Jallow''s Fruits', 'Developer Studio sidebar/app title'),
  ('ui_sidebar_subtitle', 'Fresh Produce Importers & Distributors', 'Developer Studio sidebar/app subtitle'),
  ('ui_density', 'comfortable', 'Developer Studio layout density: comfortable or compact'),
  ('developer_mode_enabled', 'true', 'Enable Developer Studio UI customization tools')
ON CONFLICT (key) DO NOTHING;

-- Advanced Developer Studio UI controls
INSERT INTO settings (key, value, description) VALUES
  ('ui_theme_radius', 'soft', 'Developer Studio global radius style: soft, standard, or sharp'),
  ('ui_font_scale', 'normal', 'Developer Studio global font scale: small, normal, or large'),
  ('ui_table_mode', 'comfortable', 'Developer Studio table density mode'),
  ('ui_page_width', 'fluid', 'Developer Studio page width mode'),
  ('ui_animation_level', 'full', 'Developer Studio animation preference'),
  ('ui_receipt_brand_lock', 'true', 'Developer Studio receipt branding lock'),
  ('developer_handoff_notes', '', 'Developer Studio project handoff notes')
ON CONFLICT (key) DO NOTHING;
