#!/bin/bash
# Exécuté une seule fois, à la création du volume.
# pilote      : base de développement, utilisateur sans droit DROP.
# pilote_test : base de test jetable, tous les droits.
set -euo pipefail

MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot <<SQL
CREATE DATABASE pilote CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE pilote_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE USER 'pilote'@'%' IDENTIFIED BY '${APP_DB_PASSWORD}';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON pilote.* TO 'pilote'@'%';

CREATE USER 'pilote_test'@'%' IDENTIFIED BY '${TEST_DB_PASSWORD}';
GRANT ALL PRIVILEGES ON \`pilote\_test%\`.* TO 'pilote_test'@'%';
SQL
