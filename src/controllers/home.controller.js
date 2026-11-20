export function createHomeController() {
    return {
        showHome(req, res) {
            const user = req.session.user;

            res.render('home', {
                title: 'Forecourt Dashboard | Fuel Fleet Loyalty',
                user,
                badges: {
                    volumeWatchUncontacted: 0,
                    fillsToReview: 0,
                    offlineQueuedFills: 0,
                },
            });
        },
    };
}

export const defaultHomeController = createHomeController();
export default defaultHomeController;
