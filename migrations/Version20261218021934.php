<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Étiquettes (ADR 006) : crée label et task_label. Aucune table existante n'est touchée.
 * Réversible sur une base où l'on a le droit de supprimer des tables (test) ; pas le compte de développement.
 */
final class Version20261218021934 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Crée les tables label et task_label.';
    }

    public function isTransactional(): bool
    {
        // MySQL valide seul chaque instruction DDL : une transaction n'apporterait rien.
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE label (id INT UNSIGNED AUTO_INCREMENT NOT NULL, name VARCHAR(120) NOT NULL, name_key VARCHAR(360) NOT NULL COLLATE `utf8mb4_bin`, owner_id INT UNSIGNED NOT NULL, UNIQUE INDEX uniq_label_owner_key (owner_id, name_key), INDEX IDX_EA750E87E3C61F9 (owner_id), PRIMARY KEY (id)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE task_label (task_id INT UNSIGNED NOT NULL, label_id INT UNSIGNED NOT NULL, INDEX IDX_C9034BC88DB60186 (task_id), INDEX IDX_C9034BC833B92F39 (label_id), PRIMARY KEY (task_id, label_id)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('ALTER TABLE label ADD CONSTRAINT FK_EA750E87E3C61F9 FOREIGN KEY (owner_id) REFERENCES app_user (id) ON DELETE CASCADE');
        $this->addSql('ALTER TABLE task_label ADD CONSTRAINT FK_C9034BC88DB60186 FOREIGN KEY (task_id) REFERENCES task (id) ON DELETE CASCADE');
        $this->addSql('ALTER TABLE task_label ADD CONSTRAINT FK_C9034BC833B92F39 FOREIGN KEY (label_id) REFERENCES label (id) ON DELETE CASCADE');
    }

    public function down(Schema $schema): void
    {
        // Supprimer task_label retire ses clés étrangères ; label ensuite.
        $this->addSql('DROP TABLE task_label');
        $this->addSql('DROP TABLE label');
    }
}
