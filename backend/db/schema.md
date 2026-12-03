# FairWork Database Schema

## Overview
The FairWork platform uses PostgreSQL for data persistence. This document outlines the core tables and relationships.

## Core Tables

### users
- id (UUID, primary key)
- name (string)
- email (string, unique)
- password_hash (string)
- role (enum: 'homeowner', 'pro')
- first_name (string)
- last_name (string)
- phone (string)
- address (JSONB)
- created_at (timestamp)
- updated_at (timestamp)

### pros
- user_id (UUID, foreign key to users.id, primary key)
- business_name (string)
- license_number (string)
- certificate_of_insurance (string - file path)
- business_registration (string - file path)
- verified (boolean)
- rating (numeric)
- completed_jobs (integer)
- created_at (timestamp)
- updated_at (timestamp)

### homeowners
- user_id (UUID, foreign key to users.id, primary key)
- preferred_services (jsonb)
- created_at (timestamp)

### services
- id (UUID, primary key)
- name (string, unique)
- description (text)
- category (string)
- estimated_duration (integer - minutes)
- created_at (timestamp)

Seeded idempotently on startup with the 7 launch services from `PRODUCT.md`: Pressure Washing, Window Cleaning, Junk Removal, Drywall Patch & Repair, Knob & Lock Install/Replace, Tree & Bush Trimming, and Gutter Cleaning.

### jobs
- id (UUID, primary key)
- homeowner_id (UUID, foreign key to users.id)
- service_id (UUID, foreign key to services.id)
- title (string)
- description (text)
- budget (numeric)
- budget_min (numeric)
- budget_max (numeric)
- location (jsonb)
- status (enum: 'open', 'in_progress', 'completed', 'cancelled')
- accepted_quote_id (UUID, foreign key to quotes.id, nullable)
- assigned_pro_id (UUID, foreign key to pros.user_id, nullable)
- completed_at (timestamp, nullable)
- paid_at (timestamp, nullable)
- agreed_amount_cents (integer, nullable)
- platform_fee_cents (integer, nullable)
- tip_cents (integer, default 0)
- pro_payout_cents (integer, nullable)
- total_charged_cents (integer, nullable)
- created_at (timestamp)
- updated_at (timestamp)

### quotes
- id (UUID, primary key)
- job_id (UUID, foreign key to jobs.id)
- pro_id (UUID, foreign key to pros.user_id)
- amount (numeric)
- description (text)
- status (enum: 'active', 'accepted', 'declined')
- submitted_at (timestamp)
- Constraints: `quotes_job_id_pro_id_unique UNIQUE (job_id, pro_id)`

### reviews
- id (UUID, primary key)
- job_id (UUID, foreign key to jobs.id, unique via `reviews_job_id_unique`)
- reviewer_id (UUID, foreign key to users.id)
- reviewee_id (UUID, foreign key to users.id)
- rating (integer, CHECK 1..5)
- comment (text)
- created_at (timestamp)
- Constraints: `reviews_job_id_unique UNIQUE (job_id)`