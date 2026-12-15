<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use Doctrine\DBAL\Connection;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;

final class DatabaseConnectionTest extends KernelTestCase
{
    public function testTestsUseTheDedicatedMysqlDatabase(): void
    {
        $connection = self::getContainer()->get(Connection::class);
        self::assertInstanceOf(Connection::class, $connection);

        $row = $connection->fetchAssociative('SELECT DATABASE() AS name, VERSION() AS version');

        self::assertIsArray($row);
        self::assertSame('pilote_test', $row['name']);
        self::assertStringStartsWith('8.4.', (string) $row['version']);
    }
}
