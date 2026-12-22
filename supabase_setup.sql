-- Run this in your Supabase SQL Editor to create the necessary tables for BloomCare

-- 1. Create the PROFILES table
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid REFERENCES auth.users NOT NULL PRIMARY KEY,
  name text,
  age integer,
  weight numeric,
  height numeric,
  blood_group text,
  pregnant_status text,
  pregnant_weeks integer,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Turn on Row Level Security (RLS) for profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Allow users to view their own profile
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
CREATE POLICY "Users can view own profile" ON public.profiles FOR SELECT USING (auth.uid() = id);

-- Allow users to insert/update their own profile
DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
DROP POLICY IF EXISTS "Users can delete own profile" ON public.profiles;
CREATE POLICY "Users can delete own profile" ON public.profiles FOR DELETE USING (auth.uid() = id);

-- 2. Create WATER LOGS table (optional, for water tracking)
CREATE TABLE IF NOT EXISTS public.water_logs (
  user_id uuid REFERENCES auth.users NOT NULL,
  date date NOT NULL,
  current_ml integer DEFAULT 0,
  target_ml integer DEFAULT 2500,
  PRIMARY KEY (user_id, date)
);
ALTER TABLE public.water_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own water logs" ON public.water_logs;
CREATE POLICY "Users can view own water logs" ON public.water_logs FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update own water logs" ON public.water_logs;
CREATE POLICY "Users can update own water logs" ON public.water_logs FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 3. Create MEAL LOGS table (optional, for meal tracking)
CREATE TABLE IF NOT EXISTS public.meal_logs (
  user_id uuid REFERENCES auth.users NOT NULL,
  date date NOT NULL,
  meal_type text NOT NULL,
  items text,
  PRIMARY KEY (user_id, date, meal_type)
);
ALTER TABLE public.meal_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own meal logs" ON public.meal_logs;
CREATE POLICY "Users can view own meal logs" ON public.meal_logs FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update own meal logs" ON public.meal_logs;
CREATE POLICY "Users can update own meal logs" ON public.meal_logs FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 4. Create MEDICAL_INFO table for syncing medicines, doctor info, and conditions
CREATE TABLE IF NOT EXISTS public.medical_info (
  user_id uuid REFERENCES auth.users NOT NULL PRIMARY KEY,
  medical_conditions text,
  doctor_info text,
  medicines text,
  updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);
ALTER TABLE public.medical_info ADD COLUMN IF NOT EXISTS weekly_plan text;
ALTER TABLE public.medical_info ADD COLUMN IF NOT EXISTS health_logs jsonb;
ALTER TABLE public.medical_info ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own medical info" ON public.medical_info;
CREATE POLICY "Users can view own medical info" ON public.medical_info FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert own medical info" ON public.medical_info;
CREATE POLICY "Users can insert own medical info" ON public.medical_info FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update own medical info" ON public.medical_info;
CREATE POLICY "Users can update own medical info" ON public.medical_info FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete own medical info" ON public.medical_info;
CREATE POLICY "Users can delete own medical info" ON public.medical_info FOR DELETE USING (auth.uid() = user_id);

-- 5. Create PERIOD_LOGS table (60-day / 2-month retention)
CREATE TABLE IF NOT EXISTS public.period_logs (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid REFERENCES auth.users NOT NULL,
  start_date date NOT NULL,
  end_date date,
  cycle_length integer DEFAULT 28,
  period_days integer DEFAULT 5,
  flow text,
  notes text,
  created_at timestamptz DEFAULT timezone('utc'::text, now()) NOT NULL,
  UNIQUE (user_id, start_date)
);
CREATE INDEX IF NOT EXISTS idx_period_logs_user_start_date ON public.period_logs (user_id, start_date DESC);
ALTER TABLE public.period_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own period logs" ON public.period_logs;
CREATE POLICY "Users can view own period logs" ON public.period_logs FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert own period logs" ON public.period_logs;
CREATE POLICY "Users can insert own period logs" ON public.period_logs FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update own period logs" ON public.period_logs;
CREATE POLICY "Users can update own period logs" ON public.period_logs FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete own period logs" ON public.period_logs;
CREATE POLICY "Users can delete own period logs" ON public.period_logs FOR DELETE USING (auth.uid() = user_id);

-- 6. Create MEDICAL_RECORDS table (400-day retention for minimum egress)
CREATE TABLE IF NOT EXISTS public.medical_records (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid REFERENCES auth.users NOT NULL,
  record_date date NOT NULL,
  record_type text DEFAULT 'lab',
  title text,
  doctor_name text,
  hospital_name text,
  extracted_data jsonb,
  file_path text,
  verified_by_user boolean DEFAULT false,
  created_at timestamptz DEFAULT timezone('utc'::text, now()) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_medical_records_user_record_date ON public.medical_records (user_id, record_date DESC);
ALTER TABLE public.medical_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own medical records" ON public.medical_records;
CREATE POLICY "Users can view own medical records" ON public.medical_records FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert own medical records" ON public.medical_records;
CREATE POLICY "Users can insert own medical records" ON public.medical_records FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update own medical records" ON public.medical_records;
CREATE POLICY "Users can update own medical records" ON public.medical_records FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete own medical records" ON public.medical_records;
CREATE POLICY "Users can delete own medical records" ON public.medical_records FOR DELETE USING (auth.uid() = user_id);

-- 7. Private Supabase Storage bucket for medical report photos/PDFs
INSERT INTO storage.buckets (id, name, public)
VALUES ('medical-files', 'medical-files', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Users can view own medical files" ON storage.objects;
CREATE POLICY "Users can view own medical files" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'medical-files'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users can upload own medical files" ON storage.objects;
CREATE POLICY "Users can upload own medical files" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'medical-files'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users can update own medical files" ON storage.objects;
CREATE POLICY "Users can update own medical files" ON storage.objects
  FOR UPDATE USING (
    bucket_id = 'medical-files'
    AND (storage.foldername(name))[1] = auth.uid()::text
  ) WITH CHECK (
    bucket_id = 'medical-files'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users can delete own medical files" ON storage.objects;
CREATE POLICY "Users can delete own medical files" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'medical-files'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- 8. Create PUSH_SUBSCRIPTIONS table for Web Push notifications
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid REFERENCES auth.users NOT NULL,
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth text NOT NULL,
  created_at timestamptz DEFAULT timezone('utc'::text, now()) NOT NULL,
  UNIQUE (user_id, endpoint)
);
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users can view own push subscriptions" ON public.push_subscriptions FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users can insert own push subscriptions" ON public.push_subscriptions FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users can update own push subscriptions" ON public.push_subscriptions FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can delete own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users can delete own push subscriptions" ON public.push_subscriptions FOR DELETE USING (auth.uid() = user_id);

-- 9. Hardening: revoke execute on public.rls_auto_enable() if it exists
-- Fixes Supabase linter warnings:
--   - anon_security_definer_function_executable
--   - authenticated_security_definer_function_executable
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'rls_auto_enable'
      AND p.pronargs = 0
  ) THEN
    REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

