<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Command\PurgeExpiredDataCommand;
use App\Entity\AccessToken;
use App\Entity\User;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;
use Symfony\Component\Cache\Adapter\AdapterInterface;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Tester\CommandTester;

/**
 * CA109, CA112 : commande app:purge-expired, preuves sur la base de test et sur le stockage réel des compteurs.
 */
final class PurgeExpiredCommandTest extends KernelTestCase
{
    private EntityManagerInterface $em;
    private AdapterInterface $limiterCache;

    protected function setUp(): void
    {
        self::bootKernel();
        $container = static::getContainer();
        $this->em = $container->get(EntityManagerInterface::class);
        $this->em->getConnection()->executeStatement('DELETE FROM app_user WHERE id > 0');
        $cache = $container->get('cache.rate_limiter');
        self::assertInstanceOf(AdapterInterface::class, $cache);
        $this->limiterCache = $cache;
        $this->limiterCache->clear();
    }

    private function tester(): CommandTester
    {
        $command = static::getContainer()->get(PurgeExpiredDataCommand::class);
        self::assertInstanceOf(PurgeExpiredDataCommand::class, $command);

        return new CommandTester($command);
    }

    private function addToken(string $email, string $hash, int $expiresAt): void
    {
        $user = new User($email, 'hash-fictif');
        $this->em->persist($user);
        $this->em->persist(new AccessToken($user, $hash, $expiresAt));
        $this->em->flush();
    }

    private function countTokens(): int
    {
        return (int) $this->em->getConnection()->fetchOne('SELECT COUNT(*) FROM access_token');
    }

    /** Nombre de fichiers du stockage des compteurs qui contiennent cette clé (sans passer par l'API du cache, qui supprimerait l'expiré à la lecture). */
    private function filesHolding(string $key): int
    {
        $dir = static::getContainer()->getParameter('kernel.share_dir').'/pools';
        $count = 0;
        foreach (new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS)) as $file) {
            if ($file->isFile() && str_contains((string) file_get_contents($file->getPathname()), $key)) {
                ++$count;
            }
        }

        return $count;
    }

    public function testExpiredTokenIsDeletedAndValidOneIsKept(): void
    {
        $this->addToken('expire@example.test', str_repeat('a', 64), time() - 10);
        $this->addToken('valide@example.test', str_repeat('b', 64), time() + 3600);

        $tester = $this->tester();
        $status = $tester->execute([]);

        self::assertSame(Command::SUCCESS, $status);
        self::assertStringContainsString('Jetons expirés supprimés : 1', $tester->getDisplay());
        self::assertStringNotContainsString('example.test', $tester->getDisplay());
        self::assertSame(1, $this->countTokens());
        self::assertSame(
            str_repeat('b', 64),
            $this->em->getConnection()->fetchOne('SELECT token_hash FROM access_token'),
        );
    }

    public function testExpiredLimiterCounterVanishesFromStorageAndActiveOneStays(): void
    {
        $expired = $this->limiterCache->getItem('purge_test_expired');
        $expired->set('compteur')->expiresAfter(1);
        $active = $this->limiterCache->getItem('purge_test_active');
        $active->set('compteur')->expiresAfter(3600);
        self::assertTrue($this->limiterCache->save($expired));
        self::assertTrue($this->limiterCache->save($active));
        self::assertSame(1, $this->filesHolding('purge_test_expired'));

        sleep(2);
        // Expiré mais toujours sur le disque : seule la commande doit l'enlever.
        self::assertSame(1, $this->filesHolding('purge_test_expired'));

        $status = $this->tester()->execute([]);

        self::assertSame(Command::SUCCESS, $status);
        self::assertSame(0, $this->filesHolding('purge_test_expired'));
        self::assertSame(1, $this->filesHolding('purge_test_active'));
        self::assertTrue($this->limiterCache->hasItem('purge_test_active'));
    }

    public function testTwoRunsInARowSucceed(): void
    {
        $this->addToken('expire@example.test', str_repeat('c', 64), time() - 10);
        $tester = $this->tester();

        self::assertSame(Command::SUCCESS, $tester->execute([]));
        self::assertStringContainsString('Jetons expirés supprimés : 1', $tester->getDisplay());
        self::assertSame(Command::SUCCESS, $tester->execute([]));
        self::assertStringContainsString('Jetons expirés supprimés : 0', $tester->getDisplay());
    }
}
