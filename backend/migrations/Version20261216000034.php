<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Crée app_user, access_token et task (ADR 001). Montante uniquement.
 */
final class Version20261216000034 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Crée les tables app_user, access_token et task.';
    }

    public function isTransactional(): bool
    {
        // MySQL valide seul chaque CREATE TABLE : une transaction n'apporterait rien.
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE access_token (id INT UNSIGNED AUTO_INCREMENT NOT NULL, token_hash CHAR(64) NOT NULL, expires_at INT UNSIGNED NOT NULL, user_id INT UNSIGNED NOT NULL, INDEX idx_access_token_expires_at (expires_at), UNIQUE INDEX uniq_access_token_hash (token_hash), INDEX IDX_B6A2DD68A76ED395 (user_id), PRIMARY KEY (id)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE app_user (id INT UNSIGNED AUTO_INCREMENT NOT NULL, email VARCHAR(180) NOT NULL, password VARCHAR(255) NOT NULL, UNIQUE INDEX uniq_app_user_email (email), PRIMARY KEY (id)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE task (id INT UNSIGNED AUTO_INCREMENT NOT NULL, title VARCHAR(120) NOT NULL, description VARCHAR(2000) DEFAULT NULL, status VARCHAR(20) NOT NULL, priority VARCHAR(20) NOT NULL, due_date DATE DEFAULT NULL, owner_id INT UNSIGNED NOT NULL, INDEX idx_task_owner_status (owner_id, status), INDEX IDX_527EDB257E3C61F9 (owner_id), PRIMARY KEY (id)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('ALTER TABLE access_token ADD CONSTRAINT FK_B6A2DD68A76ED395 FOREIGN KEY (user_id) REFERENCES app_user (id) ON DELETE CASCADE');
        $this->addSql('ALTER TABLE task ADD CONSTRAINT FK_527EDB257E3C61F9 FOREIGN KEY (owner_id) REFERENCES app_user (id) ON DELETE CASCADE');
    }

    public function down(Schema $schema): void
    {
        // Le compte de développement n'a pas DROP : une correction passe par une nouvelle migration.
        $this->throwIrreversibleMigrationException('Retour arrière refusé (ADR 001) ; écrire une nouvelle migration.');
    }
}
