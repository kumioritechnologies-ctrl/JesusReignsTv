using System.Text;
using JrTv;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace JrTv.Controllers;

[ApiController]
[Route("api/site-content")]
public class SiteContentController : ControllerBase
{
    private readonly ContentAppService _content;
    public SiteContentController(ContentAppService content) => _content = content;

    [HttpGet]
    public Task<List<SiteContentDto>> GetList() => _content.GetSiteContentAsync();

    [HttpGet("{key}")]
    public Task<SiteContentDto> Get(string key) => _content.GetSiteContentByKeyAsync(key);

    [HttpPut]
    public Task<SiteContentDto> Upsert([FromBody] UpdateSiteContentDto input) => _content.UpsertSiteContentAsync(input);
}

[ApiController]
[Route("api/content")]
public class ContentController : ControllerBase
{
    private readonly ContentAppService _content;
    public ContentController(ContentAppService content) => _content = content;

    [HttpGet("announcements")]
    public Task<List<AnnouncementDto>> GetAnnouncements() => _content.GetAnnouncementsAsync();

    [HttpPost("announcements")]
    public Task<AnnouncementDto> SaveAnnouncement([FromBody] SaveAnnouncementDto input) => _content.SaveAnnouncementAsync(input);

    [HttpDelete("announcements/{id:guid}")]
    public Task DeleteAnnouncement(Guid id) => _content.DeleteAnnouncementAsync(id);

    [HttpGet("resources")]
    public Task<List<MemberResourceDto>> GetResources() => _content.GetMemberResourcesAsync();

    [HttpPost("resources")]
    public Task<MemberResourceDto> SaveResource([FromBody] SaveMemberResourceDto input) => _content.SaveMemberResourceAsync(input);

    [HttpDelete("resources/{id:guid}")]
    public Task DeleteResource(Guid id) => _content.DeleteMemberResourceAsync(id);

    [HttpPost("newsletter/subscribe")]
    public Task Subscribe([FromBody] NewsletterSubscribeDto input) => _content.SubscribeNewsletterAsync(input);

    [HttpGet("newsletter/confirm")]
    public Task<string> Confirm([FromQuery] string token) => _content.ConfirmNewsletterAsync(token);

    [HttpPost("newsletter/unsubscribe")]
    public Task<bool> Unsubscribe([FromQuery] Guid token) => _content.UnsubscribeNewsletterAsync(token);

    [HttpPost("newsletter/unsubscribe-list")]
    public Task<bool> UnsubscribeList([FromQuery] Guid token, [FromQuery] string? list) => _content.UnsubscribeEmailListAsync(token, list);

    [HttpGet("newsletter/subscribers")]
    public Task<List<JrTv.Entities.NewsletterSubscriber>> Subscribers() => _content.GetNewsletterSubscribersAsync();

    [HttpDelete("newsletter/subscribers/{id:guid}")]
    public Task DeleteSubscriber(Guid id) => _content.DeleteNewsletterSubscriberAsync(id);

    [HttpPost("contact")]
    public Task SubmitContact([FromBody] SubmitContactDto input) => _content.SubmitContactAsync(input);

    [HttpGet("admin/contact")]
    public Task<List<ContactSubmissionDto>> GetContacts() => _content.GetContactsAsync();

    [HttpPut("admin/contact/{id:guid}")]
    public Task<ContactSubmissionDto> UpdateContact(Guid id, [FromBody] UpdateContactDto input) => _content.UpdateContactAsync(id, input);

    [HttpPost("offers")]
    public Task SubmitOffer([FromBody] SubmitPartnershipOfferDto input) => _content.SubmitPartnershipOfferAsync(input);

    [HttpGet("admin/offers")]
    public Task<List<PartnershipOfferDto>> GetOffers() => _content.GetPartnershipOffersAsync();

    [HttpPut("admin/offers/{id:guid}")]
    public Task<PartnershipOfferDto> UpdateOffer(Guid id, [FromBody] UpdatePartnershipOfferDto input) => _content.UpdatePartnershipOfferAsync(id, input);

    [HttpPost("updates")]
    public Task<MinistryUpdateDto> SendUpdate([FromBody] SendMinistryUpdateDto input) => _content.SendMinistryUpdateAsync(input);

    [HttpGet("updates")]
    public Task<List<MinistryUpdateDto>> GetUpdates() => _content.GetMinistryUpdatesAsync();
}

[ApiController]
[Route("api/media")]
public class MediaController : ControllerBase
{
    private readonly MediaAppService _media;
    public MediaController(MediaAppService media) => _media = media;

    [HttpGet("categories")]
    public Task<List<VideoCategoryDto>> GetCategories([FromQuery] bool includeInactive = false) => _media.GetCategoriesAsync(includeInactive);

    [HttpPost("categories")]
    public Task<VideoCategoryDto> SaveCategory([FromBody] SaveVideoCategoryDto input) => _media.SaveCategoryAsync(input);

    [HttpDelete("categories/{id:guid}")]
    public Task DeleteCategory(Guid id) => _media.DeleteCategoryAsync(id);

    [HttpGet("videos")]
    public Task<ListResultDto<VideoDto>> Search([FromQuery] string? q, [FromQuery] string? categorySlug, [FromQuery] int resultLimit = 24, [FromQuery] int resultOffset = 0, [FromQuery] bool includeUnpublished = false) =>
        _media.SearchVideosAsync(new SearchVideosInput { Q = q, CategorySlug = categorySlug, ResultLimit = resultLimit, ResultOffset = resultOffset, IncludeUnpublished = includeUnpublished });

    [HttpGet("videos/{slug}")]
    public Task<VideoDto> GetVideo(string slug) => _media.GetVideoBySlugAsync(slug);

    [HttpGet("videos/{id:guid}/related")]
    public Task<List<VideoDto>> Related(Guid id, [FromQuery] int limit = 6) => _media.GetRelatedVideosAsync(id, limit);

    [HttpPost("videos")]
    public Task<VideoDto> SaveVideo([FromBody] SaveVideoDto input) => _media.SaveVideoAsync(input);

    [HttpDelete("videos/{id:guid}")]
    public Task DeleteVideo(Guid id) => _media.DeleteVideoAsync(id);

    [HttpGet("favourites")]
    public Task<List<VideoDto>> Favourites() => _media.GetFavouritesAsync();

    [HttpPost("favourites/{videoId:guid}")]
    public Task<bool> ToggleFavourite(Guid videoId) => _media.ToggleFavouriteAsync(videoId);
}
