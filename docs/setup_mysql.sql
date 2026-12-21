-- SugarCane Connect: one-time MySQL 8 setup (run as root or another admin account).
--
--   mysql -u root -p < docs/setup_mysql.sql
--
-- Before running, replace CHANGE_ME_APP_PASSWORD below with the DB_PASSWORD value
-- from backend/.env. Do not commit the edited file.

CREATE DATABASE IF NOT EXISTS sugarcane_connect
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE USER IF NOT EXISTS 'sugarcane_app'@'localhost' IDENTIFIED BY 'CHANGE_ME_APP_PASSWORD';
CREATE USER IF NOT EXISTS 'sugarcane_app'@'127.0.0.1' IDENTIFIED BY 'CHANGE_ME_APP_PASSWORD';

-- Application database: everything the app and its migrations need, nothing server-wide.
GRANT ALL PRIVILEGES ON sugarcane_connect.* TO 'sugarcane_app'@'localhost';
GRANT ALL PRIVILEGES ON sugarcane_connect.* TO 'sugarcane_app'@'127.0.0.1';

-- Test database: pytest creates and drops test_sugarcane_connect on each run.
GRANT ALL PRIVILEGES ON test_sugarcane_connect.* TO 'sugarcane_app'@'localhost';
GRANT ALL PRIVILEGES ON test_sugarcane_connect.* TO 'sugarcane_app'@'127.0.0.1';

FLUSH PRIVILEGES;
