-- InternSync optional MySQL schema (phpMyAdmin import)
-- This is NOT required for the Node+JSON backend.
-- Use it only if you want a relational database copy of your data.

CREATE DATABASE IF NOT EXISTS intersync
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE intersync;

CREATE TABLE IF NOT EXISTS profiles (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  job_description TEXT NOT NULL,
  hours_required DECIMAL(10,2) NOT NULL,
  start_date DATE NOT NULL,
  expected_daily_hours DECIMAL(10,2) NOT NULL,
  workdays_json JSON NOT NULL,
  company VARCHAR(255) NULL,
  school VARCHAR(255) NULL,
  requirements TEXT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS work_logs (
  profile_id VARCHAR(64) NOT NULL,
  log_date DATE NOT NULL,
  start_time TIME NULL,
  end_time TIME NULL,
  overtime_hours DECIMAL(10,2) NOT NULL DEFAULT 0,
  breaks_json JSON NOT NULL,
  notes TEXT NULL,
  PRIMARY KEY(profile_id, log_date),
  CONSTRAINT fk_worklogs_profile
    FOREIGN KEY(profile_id) REFERENCES profiles(id)
    ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS absences (
  profile_id VARCHAR(64) NOT NULL,
  absent_date DATE NOT NULL,
  PRIMARY KEY(profile_id, absent_date),
  CONSTRAINT fk_absences_profile
    FOREIGN KEY(profile_id) REFERENCES profiles(id)
    ON DELETE CASCADE
) ENGINE=InnoDB;
