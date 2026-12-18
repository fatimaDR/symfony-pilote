<?php

declare(strict_types=1);

namespace App\Command;

use App\Repository\AccessTokenRepository;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Console\Style\SymfonyStyle;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\Cache\PruneableInterface;

/**
 * CA109, CA112 : purge sans visiteur des jetons expirés et des compteurs de limiteurs expirés.
 * À planifier toutes les heures. La sortie ne contient aucune donnée personnelle.
 */
#[AsCommand(name: 'app:purge-expired', description: 'Supprime les jetons d\'accès et les compteurs de limiteurs expirés')]
final class PurgeExpiredDataCommand extends Command
{
    public function __construct(
        private readonly AccessTokenRepository $accessTokens,
        #[Autowire(service: 'cache.rate_limiter')]
        private readonly PruneableInterface $rateLimiterCache,
    ) {
        parent::__construct();
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $io = new SymfonyStyle($input, $output);

        $deleted = $this->accessTokens->deleteExpired(time());

        if (!$this->rateLimiterCache->prune()) {
            $io->error(sprintf('Jetons expirés supprimés : %d. Élagage des compteurs : échec.', $deleted));

            return Command::FAILURE;
        }

        $io->success(sprintf('Jetons expirés supprimés : %d. Compteurs expirés élagués.', $deleted));

        return Command::SUCCESS;
    }
}
